// @effect-diagnostics nodeBuiltinImport:off - The report is scrubbed of this machine's names.
import * as NodeOS from "node:os";

import { feedbackIssue } from "@t3tools/shared/bottega/feedbackIssue";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as References from "effect/References";
import * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import { Command, Flag, GlobalFlag } from "effect/cli";

import * as ServerConfig from "../config.ts";
import { readFeedbackReports } from "../feedback/FeedbackList.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ServerSettings from "../serverSettings.ts";

import {
  FEEDBACK_SUBJECT_MESSAGE,
  FeedbackInput,
  FeedbackOffError,
  resolveFeedbackSubject,
} from "../feedback/FeedbackReport.ts";
import { scrubFeedback } from "../feedback/scrubFeedback.ts";
import {
  authLocationFlags,
  type CliAuthLocationFlags,
  projectLocationFlags,
  resolveCliAuthConfig,
} from "./config.ts";
import { jsonFlag, printJson } from "./thread.ts";

class FeedbackListError extends Schema.TaggedError<FeedbackListError>()("FeedbackListError", {
  detail: Schema.String,
}) {
  override readonly [Runtime.errorReported] = false;
  override get message(): string {
    return this.detail;
  }
}

const firstLine = (error: { readonly _tag: string; readonly message?: unknown }) =>
  (typeof error.message === "string" && error.message.trim() !== ""
    ? error.message
    : error._tag
  ).split("\n")[0];

/** Runs with this machine's settings file and paths, whether or not its server runs. */
const onThisMachine = Effect.fn("cli.feedback.onThisMachine")(function* <A, E>(
  flags: CliAuthLocationFlags,
  use: Effect.Effect<
    A,
    E,
    ServerConfig.ServerConfig | ManagedPolicy.ManagedPolicy | FileSystem.FileSystem
  >,
) {
  const config = yield* resolveCliAuthConfig(flags, yield* GlobalFlag.LogLevel, {
    quietLogs: true,
  });
  return yield* Effect.gen(function* () {
    // Settings first, from the file alone, so Off never opens the database.
    const { agentFeedback } = yield* ServerSettings.readServerSettingsFromDisk;
    if (agentFeedback.mode === "off") return yield* new FeedbackOffError({});
    return yield* use;
  }).pipe(
    Effect.provide(ManagedPolicy.layer.pipe(Layer.provideMerge(ServerConfig.layer(config)))),
    Effect.provideService(References.MinimumLogLevel, "Error"),
  );
});

/** Reads this machine's database directly, whether or not its server runs. */
const listReports = (flags: CliAuthLocationFlags) =>
  onThisMachine(
    flags,
    Effect.gen(function* () {
      const { dbPath } = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      if (!(yield* fs.exists(dbPath))) return [];
      // Read-only: no setup, no migrations, no writes, whether or not a server runs.
      return yield* readFeedbackReports.pipe(
        Effect.provide(NodeSqliteClient.layer({ filename: dbPath, readonly: true })),
      );
    }),
  );

/** One line on stderr for a failure; the runtime does not log it again. */
const oneLine = (detail: string) =>
  Console.error(detail).pipe(Effect.andThen(Effect.fail(new FeedbackListError({ detail }))));

const feedbackListCommand = Command.make("list", { ...authLocationFlags, json: jsonFlag }).pipe(
  Command.withDescription("List recent feedback reports saved on this machine, newest first."),
  Command.withHandler(
    Effect.fn("cli.feedback.list")(
      function* (flags) {
        const reports = yield* listReports(flags);
        if (flags.json) return yield* printJson(reports);
        for (const report of reports) {
          yield* Console.log(
            [
              report.createdAt,
              report.threadId ?? "-",
              report.kind,
              report.subject || "-",
              report.userRequested ? "approved" : "unprompted",
              report.sent ? "sent" : "local",
            ].join("  "),
          );
          yield* Console.log(`  expected: ${report.expected}`);
          yield* Console.log(`  actual: ${report.actual}`);
          if (report.workaround) yield* Console.log(`  workaround: ${report.workaround}`);
          if (report.trace) {
            const { turns, textTurns, entries } = report.trace;
            const turnLabel = turns === 1 ? "turn" : "turns";
            const entryLabel = entries.length === 1 ? "entry" : "entries";
            yield* Console.log(
              `  trace: outline of ${turns} ${turnLabel} (${entries.length} ${entryLabel}), text of ${textTurns}`,
            );
          }
        }
      },
      Effect.catch((error) =>
        oneLine(
          error._tag === "FeedbackOffError"
            ? error.message
            : `Could not read this machine's feedback reports: ${firstLine(error)}`,
        ),
      ),
    ),
  ),
);

export const feedbackCommand = Command.make("feedback", {
  ...projectLocationFlags,
  kind: Flag.Literals("kind", FeedbackInput.fields.kind.literals).pipe(
    Flag.withDescription("What went wrong."),
  ),
  subject: Flag.String("subject").pipe(
    Flag.withDescription(
      "The Bottega tool name, bottega command such as `bottega thread send`, or `general`.",
    ),
  ),
  expected: Flag.String("expected").pipe(Flag.withDescription("What you expected.")),
  actual: Flag.String("actual").pipe(Flag.withDescription("What happened instead.")),
  workaround: Flag.String("workaround").pipe(
    Flag.withDescription("What you did instead."),
    Flag.withDefault(""),
  ),
}).pipe(
  // bottega: The command sends nothing. It prints the link of a GitHub issue with the report, and
  // the user submits the issue. Upstream sent the report through the server in its automatic mode.
  Command.withDescription(
    "Write feedback about Bottega for the Bottega team. Prints a link that opens the report as a new GitHub issue; nothing is sent until you submit it there.",
  ),
  Command.withHandler(
    Effect.fn("cli.feedback.submit")(
      function* ({ baseDir, kind, subject, expected, actual, workaround }) {
        // This command has no list of the server's tools, so a tool is any name of their form.
        const resolved = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/u.test(subject.trim())
          ? subject.trim()
          : resolveFeedbackSubject(subject, []);
        if (resolved === undefined) return yield* oneLine(FEEDBACK_SUBJECT_MESSAGE);
        const sensitive = [NodeOS.homedir(), NodeOS.userInfo().username, NodeOS.hostname()];
        const issue = feedbackIssue({
          kind,
          subject: resolved,
          expected: scrubFeedback(expected, sensitive),
          actual: scrubFeedback(actual, sensitive),
          workaround: scrubFeedback(workaround, sensitive),
          trace: null,
        });
        yield* onThisMachine({ baseDir }, Effect.void);
        yield* Console.log("Open this link, check the report, and submit the issue on GitHub:");
        yield* Console.log(issue.url);
      },
      Effect.catchIf(
        (error) => error._tag !== "FeedbackListError",
        (error) =>
          oneLine(
            error._tag === "FeedbackOffError"
              ? error.message
              : `Could not prepare the report: ${firstLine(error)}`,
          ),
      ),
    ),
  ),
  Command.withSubcommands([feedbackListCommand]),
);
