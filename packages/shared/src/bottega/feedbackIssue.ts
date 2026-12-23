/**
 * [INPUT]: An agent feedback report that the user approved, and the Bottega repository of `brand.ts`.
 * [OUTPUT]: feedbackIssue, which gives the title, the body, and the link of a new GitHub issue for the report, and FEEDBACK_ISSUE_URL_LIMIT.
 * [POS]: The one way an agent feedback report leaves the machine: the user opens this link and submits the issue on GitHub. The web and mobile cards and the `bottega feedback` command use it.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AgentFeedbackPreview } from "@t3tools/contracts/agentFeedback";

import { BOTTEGA_REPOSITORY_URL } from "./brand.ts";

// GitHub refuses a request line above about 8 KB.
export const FEEDBACK_ISSUE_URL_LIMIT = 7_500;

const TITLE_MAX_CODE_POINTS = 120;
const FIELD_LIMITS = [300, 200, 120, 80, 40];

const KIND_LABELS: Record<AgentFeedbackPreview["kind"], string> = {
  bug: "bug",
  confusing: "confusing",
  missing_capability: "missing capability",
  wrong_docs: "wrong docs",
  other: "other",
};

const oneLine = (text: string) => text.replaceAll(/[`\s]+/gu, " ").trim();
const cut = (text: string, codePoints: number) => {
  const points = Array.from(text);
  return points.length <= codePoints ? text : `${points.slice(0, codePoints).join("")}…`;
};

// The report is text an agent wrote. A fence longer than any in it keeps GitHub from rendering a
// mention, a link, or a heading from it.
const block = (text: string) => {
  const longest = Math.max(2, ...(text.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
};

const seconds = (ms: number) => `${(ms / 1_000).toFixed(ms < 10_000 ? 1 : 0)} s`;

// The outline only: an entry's message text never goes into a public issue.
const outlineLines = (trace: NonNullable<AgentFeedbackPreview["trace"]>) =>
  trace.entries.map((entry) =>
    [
      `Turn ${entry.turn}`,
      ...(entry.type === "tool"
        ? [
            entry.tool ?? "tool",
            entry.outcome,
            entry.durationMs === undefined ? undefined : seconds(entry.durationMs),
          ]
        : [entry.type === "user" ? "user" : "agent", `${entry.length ?? 0} characters`]),
    ]
      .filter((part) => part !== undefined)
      .join(" · "),
  );

const query = (params: Record<string, string>) =>
  Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value).replaceAll("%20", "+")}`)
    .join("&");

export interface FeedbackIssue {
  readonly title: string;
  readonly body: string;
  readonly url: string;
  /** The link could not hold the whole report, so the body holds less of it and says so. */
  readonly shortened: boolean;
}

/** The new GitHub issue for a report. Nothing is sent: the user submits the form that the link opens. */
export function feedbackIssue(report: AgentFeedbackPreview): FeedbackIssue {
  const title = cut(
    `Agent feedback: ${oneLine(report.subject)} (${KIND_LABELS[report.kind]})`,
    TITLE_MAX_CODE_POINTS - 1,
  );
  const lines = report.trace === null ? [] : outlineLines(report.trace);
  const build = (fieldLimit: number, keptLines: number) => {
    const shortened =
      keptLines < lines.length ||
      [report.expected, report.actual, report.workaround].some(
        (text) => Array.from(text).length > fieldLimit,
      );
    const field = (label: string, text: string) =>
      text === "" ? [] : [`**${label}**`, block(cut(text, fieldLimit))];
    const body = [
      "An agent wrote this report in Bottega, and the user approved it.",
      `**About:** ${oneLine(report.subject)}`,
      ...field("Expected", report.expected),
      ...field("Happened", report.actual),
      ...field("Did instead", report.workaround),
      ...(keptLines === 0
        ? []
        : [
            `**Recent turns** (outline of ${report.trace?.turns ?? 0}, no message text)`,
            block(lines.slice(-keptLines).join("\n")),
          ]),
      ...(shortened ? ["_This report was shortened to fit a link._"] : []),
    ].join("\n\n");
    const url = `${BOTTEGA_REPOSITORY_URL}/issues/new?${query({ title, body, labels: "agent-feedback" })}`;
    return { title, body, url, shortened };
  };

  // The outline gives way first, oldest lines first, then the fields get shorter.
  let keptLines = lines.length;
  for (const fieldLimit of FIELD_LIMITS) {
    for (;;) {
      const issue = build(fieldLimit, keptLines);
      if (issue.url.length <= FEEDBACK_ISSUE_URL_LIMIT) return issue;
      if (keptLines === 0) break;
      keptLines = keptLines <= 4 ? 0 : Math.floor(keptLines / 2);
    }
  }
  return build(FIELD_LIMITS.at(-1)!, 0);
}
