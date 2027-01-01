// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/crypto-random-uuid -- standalone manual node:test script, no Effect runtime
/**
 * [INPUT]: An isolated Bottega stack, Playwright, and the T3 AgentDevice client.
 * [OUTPUT]: M7 CSV, App settings, error repair and dismissal, draft scope, queued edits, and timing evidence.
 * [POS]: The mobile:e2e acceptance scenario for a local simulator or emulator.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import { chromium, devices, type Page } from "playwright";
import {
  formatComposerContextReference,
  toComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { BUNDLE_ID, run } from "../../mobile-e2e/device.ts";
import { reserveAvailablePort, stopProcess, waitForPort } from "../../mobile-showcase.ts";
import { configureAi } from "./ai.ts";
import { checkAttachments, iosJourney, seedBaseReply, verifyWrite } from "./ios-journey.ts";
import { connectIos, iosSession } from "./ios-session.ts";
import { baseId, createProject, publishLedger, type Project } from "./setup.ts";
import { appFrame, baseTableAction, openWorkspace, rpc, startStack } from "./support.ts";

const root = NodePath.join(import.meta.dirname, "..", "..", "..");
const output = NodePath.join(import.meta.dirname, "reports/m7");
const projectName = "Mobile Ledger";
const otherProjectName = "Second Ledger";
const newEntry = "Coffee from Bottega mobile";
const linkedThread = "Review ledger changes";

type NativeTarget = { platform: "ios" | "android"; device: string };

function parseM7Target(args: readonly string[]): NativeTarget | undefined {
  if (args.includes("--web")) return undefined;
  const platform = args[args.indexOf("--platform") + 1];
  const device = args[args.indexOf("--device") + 1];
  if (!args.includes("--device") || !device || (platform !== "ios" && platform !== "android")) {
    throw new Error(
      "Run mobile:e2e --m7 --platform ios|android --device <device ID>, or add --web for touch layout checks.",
    );
  }
  return { platform, device };
}

async function createLinkedThread(page: Page, projectId: string) {
  const dispatch = (command: object) =>
    rpc(page, "orchestration.dispatchCommand", { commandId: crypto.randomUUID(), ...command });
  const threadId = crypto.randomUUID();
  await dispatch({
    type: "thread.create",
    threadId,
    projectId,
    title: linkedThread,
    modelSelection: { instanceId: "devReplay", model: "showcase" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    createdBy: "user",
    creationSource: "web",
  });
  for (const number of [12, 24]) {
    await dispatch({
      type: "thread.pull-request.link",
      threadId,
      host: "example.test",
      repository: "bottega/ledger",
      number,
      url: `https://example.test/bottega/ledger/pull/${number}`,
      source: "manual",
    });
  }
}

async function runM7(target: NativeTarget | undefined) {
  const directory = process.env.BOTTEGA_M7_REPORT_DIR
    ? NodePath.resolve(process.env.BOTTEGA_M7_REPORT_DIR)
    : NodePath.join(output, target?.platform ?? "web");
  const checks: string[] = [];
  const home = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-m7-"));
  if (target) {
    const state = NodePath.join(home, "userdata");
    await NodeFSP.mkdir(state);
    await NodeFSP.writeFile(
      NodePath.join(state, "settings.json"),
      JSON.stringify({
        providerInstances: {
          codex: { driver: "codex", enabled: false, config: {} },
          claudeAgent: { driver: "claudeAgent", enabled: false, config: {} },
          ...(await configureAi(home)),
        },
      }),
    );
  }
  const host = startStack(home, {
    HOME: home,
    T3CODE_DEV_INSTANCE: `m7-${NodePath.basename(home)}`,
  });
  await NodeFSP.mkdir(directory, { recursive: true });
  await Promise.all(
    ["stopped.png", "stopped-tree.json"].map((file) =>
      NodeFSP.rm(NodePath.join(directory, file), { force: true }),
    ),
  );
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let failure: unknown;
  let syncDurationMs: number | undefined;
  try {
    browser = await chromium.launch(
      target?.platform === "ios"
        ? {
            channel: "chromium",
            headless: true,
            args: ["--disable-gpu", "--enable-features=ForceMacVSyncTimerForDebugging"],
          }
        : {},
    );
    const desktop = await browser.newPage({ locale: "en-US" });
    const pairing = await host.pairing;
    if (target?.platform === "ios") {
      // A non-empty workspace enters the same project navigation as a returning user.
      const starter = await NodeFSP.mkdtemp(NodePath.join(home, "onboarding-fixture-"));
      await run(
        process.execPath,
        [
          NodePath.join(root, "apps/server/src/bin.ts"),
          "project",
          "add",
          starter,
          "--base-dir",
          home,
        ],
        { cwd: root, timeoutMs: 30_000 },
      );
    }
    await openWorkspace(desktop, pairing);
    const project = await createProject(desktop, projectName);
    const { projectId } = project;
    await rpc(desktop, "projectDb.migrate", {
      projectId,
      name: "create_entries",
      source: "agent",
      sql: "CREATE TABLE entries (id INTEGER PRIMARY KEY, label TEXT NOT NULL, amount INTEGER, category TEXT, receipt TEXT, notes TEXT)",
      tables: [{ name: "entries", description: "Records household expenses." }],
    });
    await rpc(desktop, "projectDb.exec", {
      projectId,
      source: "agent",
      sql: "INSERT INTO entries (label, amount) VALUES ('Lunch', 35)",
    });
    await publishLedger(desktop, project);
    const urlFor = (id: string) => new URL(`/apps/${projectId}/${id}`, pairing).href;
    if (target) {
      const port = host.serverPort;
      NodeAssert.ok(port, "The fixture server returned its port.");
      await createLinkedThread(desktop, projectId);
      if (target.platform === "ios") await seedBaseReply(root, home, project);
      await rpc(desktop, "server.updateSettings", {
        patch: {
          appAiModelOverrides: {
            [JSON.stringify([projectId, "hello-app"])]: {
              instanceId: "removed-provider",
              model: "old-model",
            },
          },
        },
      });
      await desktop.goto(urlFor("hello-app"));
      await appFrame(desktop, "page").getByText("Lunch", { exact: true }).waitFor();
      syncDurationMs = await nativeJourney(target, desktop, home, port, project, directory, checks);
    } else {
      const touch = await browser.newPage({
        ...devices["iPhone 15"],
        locale: "en-US",
        storageState: await desktop.context().storageState(),
      });
      await touch.goto(urlFor(baseId));
      const base = appFrame(touch, "page");
      await base.getByRole("heading", { name: "Tables", exact: true }).waitFor();
      await touch.screenshot({ path: NodePath.join(directory, "base-tables.png") });
      await base.getByRole("button", { name: /entries Records household expenses/ }).tap();
      await base.getByText("Lunch", { exact: true }).waitFor();
      const viewport = base.locator(".table-viewport");
      NodeAssert.ok(
        await viewport.evaluate((element) => element.scrollWidth > element.clientWidth),
      );
      await viewport.evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
      });
      NodeAssert.ok(await viewport.evaluate((element) => element.scrollLeft > 0));
      await viewport.evaluate((element) => {
        element.scrollLeft = 0;
      });
      const cell = base.getByRole("button", { name: "amount: 35", exact: true }).first();
      await cell.tap();
      const dialog = base.getByRole("dialog");
      await dialog.waitFor();
      const frameSize = await touch.locator('[data-app-surface="page"] iframe').boundingBox();
      const sheetSize = await dialog.boundingBox();
      NodeAssert.ok(frameSize && sheetSize);
      NodeAssert.ok(Math.abs(frameSize.y + frameSize.height - sheetSize.y - sheetSize.height) <= 4);
      await touch.screenshot({ path: NodePath.join(directory, "base-cell-sheet.png") });
      await dialog.getByLabel("amount", { exact: true }).fill("40");
      await dialog.getByRole("button", { name: "Save" }).tap();
      await base.getByRole("button", { name: "amount: 40", exact: true }).waitFor();
      const [download] = await Promise.all([
        touch.waitForEvent("download"),
        baseTableAction(base, "Export CSV"),
      ]);
      NodeAssert.equal(download.suggestedFilename(), "entries.csv");
      const csvPath = NodePath.join(directory, "entries.csv");
      await download.saveAs(csvPath);
      NodeAssert.match(await NodeFSP.readFile(csvPath, "utf8"), /"Lunch",40/);
      checks.push("Touch Base exported entries.csv with the edited value.");
      await base.getByRole("button", { name: "Tables", exact: true }).tap();
      await base.getByRole("heading", { name: "Tables", exact: true }).waitFor();
      checks.push(
        "Touch Base opens tables on a second screen, scrolls columns, and saves a cell change from a bottom sheet.",
      );
      const longName = "账".repeat(512);
      await rpc(desktop, "projectDb.migrate", {
        projectId,
        name: "create_long_named_table",
        source: "agent",
        sql: `CREATE TABLE "${longName}" (id INTEGER PRIMARY KEY); INSERT INTO "${longName}" VALUES (1)`,
        tables: [{ name: longName, description: "Long table name fixture." }],
      });
      await base.getByRole("button", { name: /Long table name fixture/ }).tap();
      const [longDownload] = await Promise.all([
        touch.waitForEvent("download"),
        baseTableAction(base, "Export CSV"),
      ]);
      NodeAssert.equal(longDownload.suggestedFilename(), "账".repeat(83) + ".csv");
      checks.push("Base exports a 512-character table name within the 255-byte filename limit.");
      await desktop.goto(urlFor("hello-app"));
      await touch.goto(urlFor("hello-app"));
      const ledger = appFrame(touch, "page");
      await ledger.getByRole("textbox", { name: "Entry" }).fill(newEntry);
      await Promise.all([
        appFrame(desktop, "page").getByText(newEntry, { exact: true }).waitFor({ timeout: 2_000 }),
        ledger.getByRole("button", { name: "Add entry" }).tap(),
      ]);
      await desktop.screenshot({ path: NodePath.join(directory, "desktop-entry.png") });
      checks.push(
        "A touch Web client entry appears on the desktop without a reload within two seconds.",
      );
      await checkQueuedAppEdit(desktop, projectId, directory, checks);
    }
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    await browser?.close();
    await host.close();
    await NodeFSP.rm(home, { recursive: true, force: true });
    await NodeFSP.writeFile(
      NodePath.join(directory, "report.json"),
      JSON.stringify(
        {
          scenario: "m7-mobile",
          target: target?.platform ?? "touch-web",
          passed: failure === undefined,
          checks,
          ...(syncDurationMs === undefined ? {} : { syncDurationMs }),
          ...(failure ? { failure: String(failure) } : {}),
        },
        null,
        2,
      ) + "\n",
    );
  }
}

async function nativeJourney(
  target: NativeTarget,
  desktop: Page,
  home: string,
  hostPort: number,
  project: Project,
  directory: string,
  checks: string[],
) {
  const { projectId } = project;
  const metroPort = await reserveAvailablePort();
  const phoneHost = target.platform === "ios" ? "127.0.0.1" : "10.0.2.2";
  const session = `bottega-m7-${process.pid}`;
  const agent = NodePath.join(root, "scripts/node_modules/agent-device/bin/agent-device.mjs");
  const deviceFlag = target.platform === "ios" ? "--udid" : "--serial";
  const agentArgs = [
    "--session",
    session,
    "--platform",
    target.platform,
    deviceFlag,
    target.device,
    "--json",
  ];
  const phone = (args: string[]) =>
    run(process.execPath, [agent, ...args, ...agentArgs], {
      cwd: root,
      timeoutMs: 180_000,
    });
  const capture = (name: string) => phone(["screenshot", NodePath.join(directory, name + ".png")]);
  const metroUrl = `http://${phoneHost}:${metroPort}`;
  await run(
    process.execPath,
    ["scripts/mobile-native-client.ts", "ensure", target.platform, target.device],
    {
      cwd: root,
      timeoutMs: 1_800_000,
    },
  );
  const metro = NodeChildProcess.spawn(
    "vp",
    [
      "exec",
      "expo",
      "start",
      "--dev-client",
      "--scheme",
      "bottega-dev",
      "--localhost",
      "--port",
      String(metroPort),
    ],
    {
      cwd: NodePath.join(root, "apps/mobile"),
      env: { ...process.env, APP_VARIANT: "development", EXPO_OFFLINE: "1", CI: "1" },
      stdio: "ignore",
      // Its own group, so stopping it also stops the expo child that owns the port.
      detached: true,
    },
  );
  let paired = false;
  try {
    await waitForPort(metroPort, "Metro", 120_000);
    const launch = new URL("bottega-dev://expo-development-client/");
    launch.searchParams.set("url", metroUrl);
    for (const flag of ["disableOnboarding", "disableAutoLaunch", "disableFab"])
      launch.searchParams.set(flag, "1");
    const ios =
      target.platform === "ios"
        ? iosSession({ phone, capture, directory, device: target.device, checks })
        : undefined;
    if (ios) {
      await connectIos(ios, {
        agent,
        agentArgs,
        root,
        home,
        origin: `http://${phoneHost}:${hostPort}`,
        launch: launch.href,
      });
    } else {
      await phone(["open", BUNDLE_ID, "--launch-url", launch.href, "--foreground"]);
      await phone(["wait", "text", "Connect an environment", "120000"]);
      await run(
        "bash",
        [
          ".agents/skills/test-t3-mobile/scripts/pair-client.sh",
          String(hostPort),
          home,
          `http://${phoneHost}:${hostPort}`,
          agent,
          ...agentArgs,
        ],
        { cwd: root, timeoutMs: 90_000 },
      );
      await phone(["wait", "absent", 'id="first-environment-setup"', "20000"]);
      checks.push(
        "The Device pairing helper opened Bottega Dev and paired with the isolated host.",
      );
    }
    paired = true;
    await phone(["wait", "text", linkedThread, "60000"]);
    await capture("linked-prs");
    const journey = ios ? await iosJourney(ios, desktop, project) : undefined;
    if (journey) await journey.enterRecord(newEntry);
    else {
      await openAndroidLedger(phone, capture, projectId, checks);
      await phone(["press", 'role=text-field label="Entry"', "--settle"]);
      await phone(["type", newEntry]);
    }
    const desktopEntry = appFrame(desktop, "page").getByText(newEntry, { exact: true });
    NodeAssert.ok(!(await desktopEntry.isVisible()));
    // oxlint-disable-next-line t3code/no-wall-clock-in-tests -- This acceptance step measures live device-to-desktop latency.
    const syncStarted = performance.now();
    const [syncDurationMs] = await Promise.all([
      desktopEntry
        .waitFor({ timeout: 2_000 })
        // oxlint-disable-next-line t3code/no-wall-clock-in-tests -- Record when the live desktop assertion resolved.
        .then(() => Math.ceil(performance.now() - syncStarted)),
      phone(["press", 'role=button label="Add entry"']),
    ]);
    NodeAssert.ok(syncDurationMs <= 2_000, `Desktop sync took ${syncDurationMs} ms.`);
    await capture("ledger-entry");
    await desktop.screenshot({ path: NodePath.join(directory, "desktop-entry.png") });
    checks.push(
      `The desktop ledger showed the phone entry in ${syncDurationMs} ms. Timing began before the native tap command.`,
    );
    if (ios && journey) {
      await verifyWrite(ios, desktop, project, home, newEntry, syncDurationMs);
      await journey.checkShortcuts(linkedThread, newEntry);
    }
    await checkAppSettings(phone, capture, desktop, projectId, checks, target.platform === "ios");
    if (target.platform === "ios") {
      await publishLedger(desktop, await createProject(desktop, otherProjectName));
    }
    await phone(["press", 'role=button label="Edit"']);
    await phone(["wait", "text", ios ? "Add attachment" : "Add to message", "15000"]);
    if (ios) {
      const editChip = 'role=button label="Create App"';
      const editor = 'role=text-view label="Ask anything"';
      const draftNote = "Keep this draft note";
      await phone(["wait", editChip, "10000"]);
      await phone(["press", editor]);
      await phone(["type", draftNote]);
      await phone(["press", `role=button label="${projectName}"`]);
      await phone(["wait", `role=button label="${otherProjectName}"`, "10000"]);
      await phone(["press", `role=button label="${otherProjectName}"`]);
      await phone(["wait", `role=button label="${otherProjectName}"`, "10000"]);
      await phone(["wait", editor, "10000"]);
      await phone(["wait", "absent", editChip, "10000"]);
      NodeAssert.ok((await editorValues(phone)).includes(draftNote));
      await capture("edit-project-switch");
      checks.push(
        "Switching to a project with the same App ID clears the App target and keeps the draft text.",
      );
      await checkAttachments(ios);
    } else {
      await phone(["press", 'role=button label="Add to message"']);
      for (const label of ["Create App", "Design options first", "Use Base to record"]) {
        await phone(["wait", "text", label, "10000"]);
      }
      await capture("composer-skills");
      checks.push("Edit opened a composer with all three App skills in its plus menu.");
    }
    return syncDurationMs;
  } catch (error) {
    if (paired) {
      await capture("stopped").catch(() => undefined);
      await phone(["snapshot", "-i"])
        .then(({ stdout }) =>
          NodeFSP.writeFile(NodePath.join(directory, "stopped-tree.json"), stdout),
        )
        .catch(() => undefined);
    }
    throw error;
  } finally {
    await phone(["close"]).catch(() => undefined);
    try {
      if (metro.pid) process.kill(-metro.pid, "SIGTERM");
    } catch {}
    await stopProcess(metro);
  }
}

async function openAndroidLedger(
  phone: (args: string[]) => ReturnType<typeof run>,
  capture: (name: string) => ReturnType<typeof run>,
  projectId: string,
  checks: string[],
) {
  await phone(["press", 'role=button label="Bottega, Threads"']);
  await phone(["find", "text", "Projects and Apps", "click", "--first"]);
  await phone(["wait", `id="bottega-app-${projectId}-${baseId}"`, "60000"]);
  await capture("projects-and-apps");
  checks.push("The thread with two fixture pull requests appeared in the native list.");

  await phone(["press", `id="bottega-app-${projectId}-${baseId}"`]);
  await phone(["wait", "text", "Records household expenses.", "20000"]);
  await phone(["wait", "stable"]);
  await capture("base-tables");
  await phone(["find", "text", "Records household expenses.", "click", "--first"]);
  await phone(["wait", "text", "Lunch", "15000"]);
  await capture("base-rows");
  checks.push("Native Base opened the project table and read the seeded row.");
  await phone(["press", 'role=button label="Add to navigation"']);
  await phone(["wait", 'role=button label="Remove from navigation"', "10000"]);
  await phone(["press", 'role=button label="Back"']);
  await phone(["press", 'role=button label="entries"']);
  await phone(["wait", "text", "Lunch", "15000"]);
  await phone(["press", 'role=button label="Remove from navigation"']);
  await phone(["wait", 'role=button label="Add to navigation"', "10000"]);
  await phone(["press", 'role=button label="Back"']);
  await phone(["wait", "absent", 'role=button label="entries"', "10000"]);
  checks.push("The phone added, opened, and removed a Base table shortcut.");
  const pinnedLedger = `id="bottega-app-${projectId}-hello-app"`;
  const openLedgerFromCatalog = async () => {
    await phone(["press", `id="bottega-catalog-${projectId}"`]);
    const entry = `id="bottega-catalog-${projectId}-hello-app"`;
    await phone(["wait", entry, "10000"]);
    await phone(["press", entry]);
    await phone(["wait", "text", "Lunch", "15000"]);
  };
  await phone(["press", pinnedLedger]);
  await phone(["wait", 'role=button label="Remove from navigation"', "10000"]);
  await phone(["press", 'role=button label="Remove from navigation"']);
  await phone(["wait", 'role=button label="Add to navigation"', "10000"]);
  await phone(["press", 'role=button label="Back"']);
  await phone(["wait", "absent", pinnedLedger, "10000"]);
  await openLedgerFromCatalog();
  checks.push("Removing the ledger shortcut hides it from navigation and keeps it in All Apps.");
  await phone(["press", 'role=button label="Add to navigation"']);
  await phone(["wait", 'role=button label="Remove from navigation"', "10000"]);
  await phone(["press", 'role=button label="Back"']);
  await phone(["wait", pinnedLedger, "10000"]);
  await phone(["press", pinnedLedger]);
  await phone(["wait", "text", "Lunch", "15000"]);
}

async function editorValues(phone: (args: string[]) => ReturnType<typeof run>) {
  const { stdout } = await phone(["snapshot", "-i"]);
  const { data } = JSON.parse(stdout) as {
    data: { nodes: readonly { label?: string; value?: string }[] };
  };
  return data.nodes.flatMap(({ label, value }) =>
    label === "Ask anything" && value ? [value] : [],
  );
}

async function checkAppSettings(
  phone: (args: string[]) => ReturnType<typeof run>,
  capture: (name: string) => ReturnType<typeof run>,
  desktop: Page,
  projectId: string,
  checks: string[],
  ios: boolean,
) {
  const app = { projectId, appId: "hello-app" };
  await rpc(desktop, "apps.reportError", {
    ...app,
    report: {
      kind: "exception",
      message: "M7 fixture error",
      at: "2026-01-01T00:00:00.000Z",
    },
    recentCalls: [{ method: "ui.ready", success: false, durationMs: 4 }],
  });
  await phone(["wait", 'role=button label="Ignore"', "15000"]);
  await phone(["wait", 'role=button label="Fix with AI"', "10000"]);
  if (ios) {
    await phone(["press", 'role=button label="Fix with AI"']);
    await phone(["wait", 'role=button label="Create App"', "15000"]);
    NodeAssert.ok(
      (await editorValues(phone)).some((value) =>
        value.includes("Fix the error this app reported."),
      ),
    );
    await capture("fix-with-ai");
    await phone(["press", 'id="BackButton"']);
    await phone(["wait", 'role=button label="Ignore"', "10000"]);
    checks.push(
      "Fix with AI opened a composer with the Create App chip and the repair sentence as draft text.",
    );
  }
  await phone(["press", 'role=button label="Ignore"']);
  await phone(["wait", "absent", 'role=button label="Ignore"', "10000"]);
  NodeAssert.deepEqual(await rpc(desktop, "apps.errors", app), { errors: [], recentCalls: [] });
  checks.push("The phone dismissed an App error and cleared its host-side report.");

  await phone(["press", 'role=button label="App settings"']);
  await phone(["wait", 'role=button label="Unavailable model"', "15000"]);
  await phone(["press", 'role=button label="Unavailable model"']);
  await phone(["press", 'label="Use global setting"']);
  await phone(["wait", 'role=button label="Use global setting"', "10000"]);
  const inherited = await rpc<{ aiModelSelection: unknown }>(desktop, "apps.getSettings", app);
  NodeAssert.equal(inherited.aiModelSelection, null);
  const { providers } = await rpc<{ providers: ServerProvider[] }>(desktop, "server.getConfig");
  const agentName = "AI default fixture";
  const provider = providers.find(({ displayName }) => displayName === agentName);
  const model = provider?.models.find(
    ({ supportsTextGeneration }) => supportsTextGeneration !== false,
  );
  NodeAssert.ok(provider && model);
  NodeAssert.ok(
    provider.enabled &&
      provider.availability !== "unavailable" &&
      provider.status !== "error" &&
      provider.auth.status === "authenticated",
    `The fixture provider must be available. Status: ${provider.status}, availability: ${provider.availability}, auth: ${provider.auth.status}, detail: ${provider.message}`,
  );
  await phone(["press", 'role=button label="Use global setting"']);
  const modelName = model.name ?? model.slug;
  const modelRow = `label="${modelName}, ${agentName}"`;
  await phone(["wait", modelRow, "10000"]);
  await phone(["press", modelRow]);
  await phone(["wait", `role=button label="${agentName} · ${modelName}"`, "10000"]);
  NodeAssert.deepEqual(await rpc(desktop, "apps.getSettings", app), {
    aiModelSelection: { instanceId: provider.instanceId, model: model.slug },
  });
  await capture("app-settings");
  await phone(["press", 'role=button label="Back"']);
  checks.push("The phone reset an unavailable App model and saved a new model to the host.");
}

async function checkQueuedAppEdit(
  page: Page,
  projectId: string,
  directory: string,
  checks: string[],
) {
  const { environment } = await rpc<{ environment: { environmentId: string } }>(
    page,
    "server.getConfig",
  );
  const { environmentId } = environment;
  const threadId = crypto.randomUUID();
  const dispatch = (command: object) =>
    rpc(page, "orchestration.dispatchCommand", { commandId: crypto.randomUUID(), ...command });
  await dispatch({
    type: "thread.create",
    threadId,
    projectId,
    title: "Edit the ledger",
    modelSelection: { instanceId: "devReplay", model: "showcase" },
    runtimeMode: "approval-required",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    createdBy: "user",
    creationSource: "mobile",
  });
  const send = (
    messageId: string,
    text: string,
    mode: "defer_start" | "queue_after_active",
    records: readonly unknown[] = [],
  ) =>
    dispatch({
      type: "message.dispatch",
      threadId,
      messageId,
      text,
      attachments: [],
      createdBy: "user",
      creationSource: "mobile",
      dispatchMode: { type: mode },
      context: { version: 1, records },
    });
  await send(crypto.randomUUID(), "Prepare the workspace.", "defer_start");
  const messageId = crypto.randomUUID();
  // Pasting on mobile gives the chip a new reference ID and keeps the target record.
  const skill = {
    version: 1,
    kind: "bottega-skill",
    contextId: toComposerContextId(crypto.randomUUID()),
    label: "Edit Ledger",
    skillId: "create-app",
    target: { environmentId, projectId, appId: "hello-app" },
  } as const;
  const reference = formatComposerContextReference(skill);
  await send(messageId, reference + " Add a total.", "queue_after_active", [skill]);
  const read = () =>
    rpc<OrchestrationV2ThreadProjection>(page, "orchestration.getThreadProjection", { threadId });
  const before = await read();
  const run = before.runs.find((candidate) => candidate.userMessageId === messageId);
  NodeAssert.equal(run?.status, "queued");
  NodeAssert.deepEqual(before.messages.find(({ id }) => id === messageId)?.context?.records, [
    skill,
  ]);

  await page.goto(new URL(`/${environmentId}/${threadId}`, page.url()).href);
  const edit = page.getByRole("button", { name: "Edit queued message", exact: true });
  const save = page.getByRole("button", { name: "Update queued message", exact: true });
  const editor = page.getByRole("textbox").and(page.locator('[contenteditable="true"]')).last();
  await edit.click();
  const remove = page.getByRole("button", { name: "Remove Edit Ledger", exact: true });
  await remove.waitFor();
  await editor.press("End");
  await page.keyboard.insertText(" Include tax.");
  await page.screenshot({ path: NodePath.join(directory, "queued-app-edit.png") });
  await save.click();
  await save.waitFor({ state: "hidden" });
  const after = await read();
  const saved = after.messages.find(({ id }) => id === messageId);
  NodeAssert.equal(after.runs.find(({ id }) => id === run?.id)?.status, "queued");
  NodeAssert.equal(saved?.text, reference + " Add a total. Include tax.");
  NodeAssert.deepEqual(saved?.context?.records, [skill]);

  await edit.click();
  await remove.click();
  await remove.waitFor({ state: "hidden" });
  await save.click();
  await save.waitFor({ state: "hidden" });
  const withoutTag = (await read()).messages.find(({ id }) => id === messageId);
  NodeAssert.equal(withoutTag?.text, "Add a total. Include tax.");
  NodeAssert.deepEqual(withoutTag?.context?.records ?? [], []);
  checks.push(
    "Web retains the scoped target of a copied mobile App chip until the chip is removed.",
  );
}

if (import.meta.main) await runM7(parseM7Target(process.argv.slice(2)));
