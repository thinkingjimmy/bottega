// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalFetch:off cryptoRandomUUID:off processEnv:off childProcess:off -- standalone manual node:test script, no Effect runtime
/**
 * [INPUT]: The repository dev runner and Playwright browser pages and locators.
 * [OUTPUT]: Isolated stack startup, workspace navigation, RPC, preview handoff, and Base actions.
 * [POS]: Runtime and browser helpers for the manual mobile acceptance check.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import * as NodeUtil from "node:util";
import type { FrameLocator, Locator, Page } from "playwright";

export const exec = NodeUtil.promisify(NodeChildProcess.execFile);

const root = NodePath.join(import.meta.dirname, "..", "..", "..");

/** Starts the development server and web client against an isolated Bottega home. */
export function startStack(home: string, env?: NodeJS.ProcessEnv) {
  const runner = NodeChildProcess.spawn(
    process.execPath,
    [
      NodePath.join(root, "scripts/dev-runner.ts"),
      "dev",
      "--home-dir",
      home,
      "--no-seed",
      "--no-auto-bootstrap-project-from-cwd",
    ],
    {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const exited = new Promise<[NodeJS.Signals | null, number | null]>((resolve) => {
    runner.once("exit", (code, signal) => resolve([signal, code]));
  });
  const output: string[] = [];
  let serverPort: number | undefined;
  const pairing = new Promise<URL>((resolve, reject) => {
    const lines = NodeReadline.createInterface({ input: runner.stdout });
    const errors = NodeReadline.createInterface({ input: runner.stderr });
    const collect = (line: string) => {
      const port = /\[dev-runner\].*\bserverPort=(\d+)\b/.exec(line)?.[1];
      if (port !== undefined) serverPort = Number(port);
      const url = /pairingUrl:\s*(\S+)/.exec(line)?.[1];
      if (url) {
        resolve(new URL(url));
      } else {
        output.push(line.replace(/\/~[\w-]+\.[\w-]+/g, "/~[redacted]"));
        if (output.length > 25) output.shift();
      }
    };
    lines.on("line", collect);
    errors.on("line", collect);
    runner.once("error", reject);
    void exited.then(
      ([, code]) => reject(new Error(`Development stack exited (${code})\n${output.join("\n")}`)),
      reject,
    );
  });
  return {
    pairing,
    pid: runner.pid,
    output,
    get serverPort() {
      return serverPort;
    },
    async close() {
      if (runner.exitCode === null && runner.signalCode === null) {
        runner.kill("SIGTERM");
        await exited;
      }
    },
  };
}

export async function openWorkspace(page: Page, pairing: URL) {
  await page.goto(pairing.href);
  const welcome = page.getByRole("heading", { name: "Welcome to Bottega" });
  const apps = page.getByRole("link", { name: "Apps", exact: true });
  await welcome.or(apps).first().waitFor({ timeout: 60_000 });
  if (await welcome.isVisible()) {
    const skip = page.getByRole("button", { name: "Start without an agent" });
    await (
      (await skip.isVisible()) ? skip : page.getByRole("button", { name: "Start", exact: true })
    ).click();
  }
  await apps.waitFor();
}

export async function openProjectChat(page: Page, origin: string, projectName: string) {
  // Home opens the new project's thread instead of the one without a project.
  await page.goto(origin);
  await page
    .getByRole("button", { name: `New thread in ${projectName}` })
    .first()
    .click();
}

export function previewInputWithControl(surface: Locator) {
  return surface
    .getByRole("textbox", { name: "Browser page", exact: true })
    .and(surface.locator(":enabled"));
}

export async function takePreviewControl(surface: Locator) {
  const input = previewInputWithControl(surface);
  const take = surface
    .getByRole("button", { name: "Take control", exact: true })
    .and(surface.locator(":enabled"));
  await input.or(take).first().waitFor({ state: "attached" });
  if (!(await input.count())) await take.click();
  await input.waitFor({ state: "attached" });
}

export async function releasePreviewControl(page: Page) {
  await page.getByRole("button", { name: "Preview menu", exact: true }).press("Enter");
  await page.getByRole("menuitem", { name: "Release control", exact: true }).press("Enter");
}

export async function rpc<Result>(page: Page, method: string, input: object = {}): Promise<Result> {
  return page.evaluate(
    ({ method, input }) =>
      new Promise((resolve, reject) => {
        const url = new URL("/ws?orchestrationProtocol=2", location.href);
        url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
        const socket = new WebSocket(url);
        const finish = (error?: Error, value?: unknown) => {
          deadline.removeEventListener("abort", onTimeout);
          socket.close();
          if (error) reject(error);
          else resolve(value as Result);
        };
        const deadline = AbortSignal.timeout(15_000);
        const onTimeout = () => finish(new Error(`${method} did not reply`));
        deadline.addEventListener("abort", onTimeout, { once: true });
        socket.onopen = () =>
          socket.send(
            JSON.stringify({
              _tag: "Request",
              id: "1",
              tag: method,
              headers: [],
              payload: input,
            }),
          );
        socket.onerror = () => finish(new Error(`Could not connect for ${method}`));
        socket.onmessage = ({ data }) => {
          const message = JSON.parse(String(data));
          if (message._tag !== "Exit") return;
          if (message.exit._tag === "Success") finish(undefined, message.exit.value);
          else finish(new Error(`${method}: ${JSON.stringify(message.exit.cause)}`));
        };
      }),
    { method, input },
  );
}

export function appFrame(page: Page, surface: "page" | "panel" | "window") {
  return page.frameLocator(`[data-app-surface="${surface}"] iframe`);
}

const startsWith = (name: string) =>
  new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:\\s|$)");

/** Opens a Base table from the switcher in the table header. */
export async function openBaseTable(base: FrameLocator, name: string) {
  await base.getByRole("button", { name: "Tables", exact: true }).click();
  await base.getByRole("option", { name: startsWith(name) }).click();
  await base.getByRole("heading", { name, exact: true }).waitFor();
}

/** Runs an item of the table actions menu beside the table name. */
export async function baseTableAction(base: FrameLocator, name: string) {
  await base.getByRole("button", { name: "Table actions", exact: true }).click();
  await base.getByRole("menuitem", { name, exact: true }).click();
}

/** Runs an item of the active view's menu on its tab. */
export async function baseViewAction(base: FrameLocator, name: string) {
  await base.getByRole("button", { name: "View actions", exact: true }).click();
  await base.getByRole("menuitem", { name, exact: true }).click();
}

/** Runs a column action from the Fields menu, which every view has. Omit the column for Add column. */
export async function baseColumnAction(base: FrameLocator, name: string, column?: string) {
  await base.getByRole("button", { name: "Fields", exact: true }).click();
  const item = base.getByRole("menuitem", { name, exact: true });
  if (!column) return item.click();
  // The keyboard opens the column submenu; a direct pointer jump can cross a sibling and close it.
  await base.getByRole("menuitem", { name: column, exact: true }).press("ArrowRight");
  await item.press("Enter");
}
