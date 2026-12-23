/**
 * [INPUT]: An isolated development host and an AgentDevice session for a fresh simulator.
 * [OUTPUT]: Paired Bottega Dev, native control snapshots, and local screenshots.
 * [POS]: Device access for the manual iOS M7 journey.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The manual release check controls local subprocesses.
import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { Snapshot } from "../../mobile-e2e/checks.ts";
import { BUNDLE_ID, run, type RunResult } from "../../mobile-e2e/device.ts";
import { screenSize, type IosNode, type ScreenText } from "./ios-controls.ts";

type Screen = { nodes: readonly IosNode[]; viewport?: Snapshot["viewport"] };
interface Session {
  phone: (args: string[]) => Promise<RunResult>;
  capture: (name: string) => Promise<RunResult>;
  directory: string;
  device: string;
  checks: string[];
}

export type IosSession = ReturnType<typeof iosSession>;

export function iosSession({ phone, capture, directory, device, checks }: Session) {
  const save = (name: string, value: unknown) =>
    NodeFSP.writeFile(
      NodePath.join(directory, name + ".json"),
      JSON.stringify(value, null, 2) + "\n",
    );

  const snapshot = async (name?: string, ...args: string[]) => {
    const { stdout } = await phone(["snapshot", ...args]);
    const { data } = JSON.parse(stdout) as { data: Screen };
    if (name) await save(name, data.nodes);
    return { ...data, viewport: screenSize(data) };
  };

  const readText = async (name: string) => {
    const { stdout } = await run("xcrun", [
      "swift",
      NodePath.join(import.meta.dirname, "read-screen.swift"),
      NodePath.join(directory, name + ".png"),
    ]);
    return JSON.parse(stdout) as ScreenText[];
  };

  const press = (selector: string) => phone(["press", selector]);
  const button = (label: string) => press('role=button label="' + label + '"');
  const waitText = (text: string) => phone(["wait", "text", text, "20000"]);
  const tap = (screen: Snapshot, point: Pick<ScreenText, "x" | "y">) => {
    const { width, height } = screen.viewport;
    NodeAssert.ok(
      width > 0 && height > 0 && point.x > 0 && point.x < 1 && point.y > 0 && point.y < 1,
    );
    return phone([
      "press",
      String(Math.round(point.x * width)),
      String(Math.round(point.y * height)),
    ]);
  };

  return {
    phone,
    capture,
    directory,
    device,
    checks,
    save,
    snapshot,
    readText,
    press,
    button,
    waitText,
    tap,
  };
}

interface Pairing {
  agent: string;
  agentArgs: string[];
  root: string;
  home: string;
  origin: string;
  launch: string;
}

export async function connectIos(
  session: IosSession,
  { agent, agentArgs, root, home, origin, launch }: Pairing,
) {
  const { phone, device, snapshot, press, button, readText, directory } = session;
  await phone(["open", BUNDLE_ID, "--launch-url", launch]);
  // SpringBoard's first-launch prompt can sit outside the app's accessibility tree.
  const firstOpen = NodePath.join(directory, "first-open.png");
  await run("xcrun", ["simctl", "io", device, "screenshot", firstOpen]);
  const lines = await readText("first-open");
  if (lines.some((line) => /open in .?Bottega Dev/i.test(line.text))) {
    const open = lines.find((line) => line.text === "Open");
    const cancel = lines.find((line) => line.text === "Cancel");
    NodeAssert.ok(
      open && cancel && open.x > cancel.x,
      "Cannot identify the Bottega Dev launch prompt",
    );
    // The app cannot serve a snapshot while SpringBoard is holding the launch.
    await phone(["alert", "accept"]);
  }
  await phone(["wait", 'id="first-environment-setup"', "120000"]);
  await button("Connect manually");
  await phone(["wait", 'label="Address or pairing link"', "10000"]);
  // Never put a pairing credential in argv, failure output or a report snapshot.
  const field = async (type: string, label: string) =>
    (await snapshot(undefined, "-i")).nodes.find((n) => n.type === type && n.label === label);
  try {
    const result = await run(
      process.execPath,
      [
        NodePath.join(root, "apps/server/src/bin.ts"),
        "auth",
        "pairing",
        "create",
        "--base-dir",
        home,
        "--base-url",
        origin,
        "--ttl",
        "10m",
        "--label",
        "Release simulator",
        "--json",
      ],
      { cwd: root, timeoutMs: 30_000 },
    );
    const issued = JSON.parse(result.stdout) as { pairUrl: string; credential: string };
    NodeAssert.ok(new URL(issued.pairUrl).origin === origin && issued.credential);
    for (const [label, value] of [
      ["Address or pairing link", origin],
      ["Pairing code", issued.credential],
    ] as const) {
      const input = await field("TextField", label);
      NodeAssert.ok(input?.ref);
      await new Promise<void>((resolve, reject) => {
        const child = NodeChildProcess.spawn(
          process.execPath,
          [agent, "fill", "@" + input.ref, "--text-stdin", ...agentArgs],
          {
            cwd: root,
            stdio: ["pipe", "ignore", "ignore"],
            timeout: 30_000,
          },
        );
        child.on("error", reject);
        child.stdin.on("error", reject);
        // AgentDevice can exit with a verification error for a correctly filled WebKit field.
        // Read back the actual value without ever reporting it.
        child.once("close", (code) =>
          code === 0 || code === 1 ? resolve() : reject(new Error("Failed to fill pairing field")),
        );
        child.stdin.end(value);
      });
      NodeAssert.ok((await field("TextField", label))?.value === value);
    }
    const connect = await field("Button", "Connect");
    NodeAssert.ok(connect?.ref);
    await press("@" + connect.ref);
    await phone(["wait", "absent", 'id="first-environment-setup"', "20000"]);
  } catch {
    throw new Error("Bottega Dev could not pair with the isolated test host.");
  }
  session.checks.push("The native client paired with the isolated host through Connect manually.");
}
