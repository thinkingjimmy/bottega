/**
 * [INPUT]: feedbackIssue and reports that could break a GitHub issue link.
 * [OUTPUT]: Checks that the link holds the approved report, renders nothing from it, and fits GitHub's limit.
 * [POS]: Failure cases of the agent feedback issue link.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "@effect/vitest";

import { FEEDBACK_ISSUE_URL_LIMIT, feedbackIssue } from "./feedbackIssue.ts";

const report = {
  kind: "bug" as const,
  subject: "t3_thread_read",
  expected: "Items for a completed thread.",
  actual: "No items.",
  workaround: "",
  trace: null,
};

const fences = (body: string) => body.match(/^`{3,}/gmu) ?? [];

describe("feedbackIssue", () => {
  it("opens the new-issue form of the Bottega repository with the report", () => {
    const issue = feedbackIssue({ ...report, workaround: "Read the files instead." });
    const url = new URL(issue.url);
    expect(url.origin + url.pathname).toBe("https://github.com/thinkingjimmy/bottega/issues/new");
    expect(url.searchParams.get("title")).toBe(issue.title);
    expect(url.searchParams.get("body")).toBe(issue.body);
    expect(issue.title).toBe("Agent feedback: t3_thread_read (bug)");
    for (const text of [report.expected, report.actual, "Read the files instead."]) {
      expect(issue.body).toContain(text);
    }
    expect(issue.shortened).toBe(false);
  });

  it("leaves out an empty workaround and a missing outline", () => {
    const { body } = feedbackIssue(report);
    expect(body).not.toContain("Did instead");
    expect(body).not.toContain("Recent turns");
  });

  it("renders nothing from the report: a mention or a fence in it stays inside a longer fence", () => {
    const { body } = feedbackIssue({
      ...report,
      expected: "Thanks @octocat\n````\n# Not a heading\n[link](https://example.com)",
    });
    const opened = fences(body);
    // The field's own fence has four backticks, so its block uses five.
    expect(opened).toContain("`````");
    const start = body.indexOf("`````");
    const end = body.indexOf("`````", start + 5);
    expect(body.slice(start, end)).toContain("@octocat");
    expect(body.slice(start, end)).toContain("# Not a heading");
    // Outside the blocks, the body has no text of the report.
    const outside = body.slice(0, start) + body.slice(end + 5);
    expect(outside).not.toContain("@octocat");
  });

  it("keeps the title on one line and bounded", () => {
    const { title } = feedbackIssue({ ...report, subject: `general\n# x ${"y".repeat(400)}` });
    expect(title).not.toMatch(/[\n\r`]/u);
    expect(Array.from(title).length).toBeLessThanOrEqual(120);
  });

  it("lists the outline newest last, without message text", () => {
    const { body } = feedbackIssue({
      ...report,
      trace: {
        turns: 2,
        textTurns: 1,
        truncated: false,
        entries: [
          { turn: 1, type: "user", length: 12, text: "a private message" },
          { turn: 1, type: "tool", tool: "t3_thread_read", outcome: "error", durationMs: 1_500 },
          { turn: 2, type: "assistant", length: 40 },
        ],
      },
    });
    expect(body).toContain("Recent turns");
    expect(body).toContain("Turn 1 · user · 12 characters");
    expect(body).toContain("Turn 1 · t3_thread_read · error · 1.5 s");
    expect(body).toContain("Turn 2 · agent · 40 characters");
    // A public issue never gets message text, also when a trace holds it.
    expect(body).not.toContain("a private message");
  });

  it("fits GitHub's limit when every field is full of text that encodes long", () => {
    const full = "数据表没有返回任何行，".repeat(28).slice(0, 300);
    const issue = feedbackIssue({
      kind: "missing_capability",
      subject: "bottega_base_query",
      expected: full,
      actual: full,
      workaround: full,
      trace: {
        turns: 5,
        textTurns: 0,
        truncated: true,
        entries: Array.from({ length: 80 }, (_, index) => ({
          turn: Math.floor(index / 16) + 1,
          type: "tool" as const,
          tool: `bottega_base_query_${index}`,
          outcome: "ok" as const,
          durationMs: 1_200,
        })),
      },
    });
    expect(issue.url.length).toBeLessThanOrEqual(FEEDBACK_ISSUE_URL_LIMIT);
    expect(issue.shortened).toBe(true);
    // Each field keeps its start, and the body says that it was shortened.
    expect(issue.body.split("数据表没有返回任何行").length).toBeGreaterThan(3);
    expect(issue.body).toContain("shortened");
    expect(new URL(issue.url).searchParams.get("body")).toBe(issue.body);
  });

  it("drops the oldest outline lines first", () => {
    const entries = Array.from({ length: 200 }, (_, index) => ({
      turn: index + 1,
      type: "tool" as const,
      tool: `tool_${index + 1}`,
      outcome: "ok" as const,
    }));
    const issue = feedbackIssue({
      ...report,
      trace: { turns: 200, textTurns: 0, truncated: false, entries },
    });
    expect(issue.url.length).toBeLessThanOrEqual(FEEDBACK_ISSUE_URL_LIMIT);
    expect(issue.body).toContain("tool_200");
    expect(issue.body).not.toContain("tool_1 ·");
    expect(issue.shortened).toBe(true);
  });
});
