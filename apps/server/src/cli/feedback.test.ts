import * as NodeOS from "node:os";
import * as NodeSqlite from "node:sqlite";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as NetService from "@t3tools/shared/Net";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Runtime from "effect/Runtime";
import * as TestConsole from "effect/testing/TestConsole";
import * as Command from "effect/cli/Command";
import { vi } from "vite-plus/test";

import { makeCli } from "../binCli.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { FEEDBACK_OFF_MESSAGE, T3_CLI_COMMANDS } from "../feedback/FeedbackReport.ts";
import * as McpBridge from "../mcp/AcpMcpStdioBridge.ts";
import { feedbackCommand } from "./feedback.ts";

const listedPaths = (command: Command.Command.Any, path: string): ReadonlyArray<string> => [
  path,
  ...command.subcommands.flatMap((group) =>
    group.commands
      .filter((child) => !child.unlisted)
      .flatMap((child) => listedPaths(child, `${path} ${child.name}`)),
  ),
];

it.effect("feedback subjects name every listed t3 command", () =>
  Effect.gen(function* () {
    const cli = yield* makeCli({ cloudEnabled: true });
    expect([...T3_CLI_COMMANDS].sort()).toEqual([...listedPaths(cli, "t3")].sort());
  }),
);

/** Runs a failing command: stderr gets exactly one line, and the runtime logs nothing more. */
const expectOneLine = (args: ReadonlyArray<string>, baseDir: string, stderr: string) =>
  Effect.gen(function* () {
    const before = (yield* TestConsole.errorLines).length;
    const error = yield* Command.runWith(feedbackCommand, { version: "0.0.0" })([
      ...args,
      "--base-dir",
      baseDir,
    ]).pipe(Effect.flip);
    const lines = (yield* TestConsole.errorLines).slice(before);
    expect(lines, args.join(" ")).toHaveLength(1);
    expect(String(lines[0]), args.join(" ")).toContain(stderr);
    if (stderr === FEEDBACK_OFF_MESSAGE) expect(lines).toEqual([FEEDBACK_OFF_MESSAGE]);
    expect((error as { readonly [Runtime.errorReported]?: boolean })[Runtime.errorReported]).toBe(
      false,
    );
  });

// bottega: The command sends nothing. It prints the link of a GitHub issue that the user submits.
it.effect("prints the issue link of a report, and reads reports only while feedback is on", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-feedback-cli-" });
    yield* fs.makeDirectory(path.join(baseDir, "userdata"), { recursive: true });
    const setMode = (dir: string, mode: "off" | "on-request") =>
      fs.writeFileString(
        path.join(dir, "userdata", "settings.json"),
        JSON.stringify({ agentFeedback: { mode } }),
      );
    const turnOn = (dir: string) => setMode(dir, "on-request");
    const submit = [
      "--kind",
      "bug",
      "--subject",
      "bottega thread show",
      "--expected",
      "The failure reason",
      "--actual",
      `Nothing, in ${NodeOS.homedir()}/project`,
    ];

    // On by default, with no settings file and no server: the link holds the scrubbed report.
    using session = vi.spyOn(McpBridge, "mcpToolSession");
    yield* Command.runWith(feedbackCommand, { version: "0.0.0" })([
      ...submit,
      "--base-dir",
      baseDir,
    ]);
    const link = (yield* TestConsole.logLines)
      .map(String)
      .find((line) => line.startsWith("https://github.com/"));
    const issue = new URL(link ?? "");
    expect(issue.pathname.endsWith("/issues/new")).toBe(true);
    expect(issue.searchParams.get("title")).toBe("Agent feedback: bottega thread show (bug)");
    expect(issue.searchParams.get("body")).toContain("The failure reason");
    expect(issue.searchParams.get("body")).not.toContain(NodeOS.homedir());
    expect(session).not.toHaveBeenCalled();
    // A subject that names nothing of Bottega is filed under general instead of refused.
    const beforeGeneral = (yield* TestConsole.logLines).length;
    yield* Command.runWith(feedbackCommand, { version: "0.0.0" })([
      "--kind",
      "bug",
      "--subject",
      "my code",
      "--expected",
      "a",
      "--actual",
      "b",
      "--base-dir",
      baseDir,
    ]);
    const generalLink = (yield* TestConsole.logLines)
      .slice(beforeGeneral)
      .map(String)
      .find((line) => line.startsWith("https://github.com/"));
    const generalIssue = new URL(generalLink ?? "");
    expect(generalIssue.searchParams.get("title")).toBe("Agent feedback: general (bug)");

    // Off: one line, for a report and for the list.
    yield* setMode(baseDir, "off");
    yield* expectOneLine(submit, baseDir, FEEDBACK_OFF_MESSAGE);
    yield* expectOneLine(["list"], baseDir, FEEDBACK_OFF_MESSAGE);
    // Off is read from the settings file alone: listing opened no database, so none exists.
    const dbPath = path.join(baseDir, "userdata", "statev2.sqlite");
    expect(yield* fs.exists(dbPath)).toBe(false);
    const listJson = (dir: string) =>
      Command.runWith(feedbackCommand, { version: "0.0.0" })([
        "list",
        "--json",
        "--base-dir",
        dir,
      ]).pipe(
        Effect.andThen(TestConsole.logLines),
        Effect.map((lines) => JSON.parse(String(lines.at(-1)))),
      );

    // A file the server rejects reads as the defaults, so On, as the server would read it.
    const rejected = yield* fs.makeTempDirectoryScoped({ prefix: "t3-feedback-cli-" });
    yield* fs.makeDirectory(path.join(rejected, "userdata"), { recursive: true });
    yield* fs.writeFileString(
      path.join(rejected, "userdata", "settings.json"),
      '{"agentFeedback":{"mode":"off"},"providers":1}',
    );
    expect(yield* listJson(rejected)).toEqual([]);

    // On, a damaged database is one line too.
    const damaged = yield* fs.makeTempDirectoryScoped({ prefix: "t3-feedback-cli-" });
    yield* fs.makeDirectory(path.join(damaged, "userdata"), { recursive: true });
    yield* turnOn(damaged);
    yield* fs.writeFileString(path.join(damaged, "userdata", "statev2.sqlite"), "not a database");
    yield* expectOneLine(["list"], damaged, "Could not read this machine's feedback reports: ");

    // A database from before agent feedback, with no table for it, lists nothing.
    const older = yield* fs.makeTempDirectoryScoped({ prefix: "t3-feedback-cli-" });
    yield* fs.makeDirectory(path.join(older, "userdata"), { recursive: true });
    yield* turnOn(older);
    const olderDatabase = new NodeSqlite.DatabaseSync(
      path.join(older, "userdata", "statev2.sqlite"),
    );
    olderDatabase.exec("CREATE TABLE projection_projects (project_id TEXT)");
    olderDatabase.close();
    expect(yield* listJson(older)).toEqual([]);

    // On, the list prints each stored report whole, trace included, with no server running.
    yield* turnOn(baseDir);
    yield* Effect.scoped(Layer.build(SqlitePersistence.layerFromPath(dbPath)));
    const trace = {
      turns: 1,
      textTurns: 0,
      truncated: false,
      entries: [{ turn: 1, type: "user", length: 4 }],
    };
    const database = new NodeSqlite.DatabaseSync(dbPath);
    database
      .prepare(
        `INSERT INTO agent_feedback (id, thread_id, run_id, created_at, kind, subject, expected,
          actual, workaround, user_requested, trace, source, sent)
        VALUES ('r1', 't1', 'run1', '2026-11-17T00:00:00.000Z', 'bug', 't3_thread_read', 'a', 'b',
          '', 1, ?, 'mcp', 1)`,
      )
      .run(JSON.stringify(trace));
    database.close();
    expect(yield* listJson(baseDir)).toEqual([
      {
        id: "r1",
        threadId: "t1",
        createdAt: "2026-11-17T00:00:00.000Z",
        kind: "bug",
        subject: "t3_thread_read",
        expected: "a",
        actual: "b",
        workaround: "",
        userRequested: true,
        trace,
        source: "mcp",
        sent: true,
      },
    ]);

    const before = (yield* TestConsole.logLines).length;
    const list = Command.runWith(feedbackCommand, { version: "0.0.0" });
    const traceDb = new NodeSqlite.DatabaseSync(dbPath);
    const setTrace = traceDb.prepare("UPDATE agent_feedback SET trace = ? WHERE id = 'r1'");
    for (const next of [trace, { ...trace, turns: 2 }]) {
      setTrace.run(JSON.stringify(next));
      yield* list(["list", "--base-dir", baseDir]);
    }
    traceDb.close();
    const lines = (yield* TestConsole.logLines).slice(before).map(String);
    expect(lines.filter((line) => line.startsWith("  trace: "))).toEqual([
      "  trace: outline of 1 turn (1 entry), text of 0",
      "  trace: outline of 2 turns (1 entry), text of 0",
    ]);
  }).pipe(
    Effect.scoped,
    Effect.provide(
      Layer.mergeAll(
        NodeServices.layer,
        NodeCrypto.layer,
        NetService.layer,
        ConfigProvider.layer(ConfigProvider.fromEnv({ env: { T3CODE_PORT: "3773" } })),
      ),
    ),
  ),
);
