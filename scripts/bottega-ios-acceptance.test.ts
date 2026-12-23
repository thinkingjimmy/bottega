/**
 * [INPUT]: An existing simulator and a release attempt that can fail after pairing.
 * [OUTPUT]: Verifies ownership and fresh simulator state across acceptance runs.
 * [POS]: Local release tests with no Xcode or simulator dependency.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Exercise the launcher's actual home directory policy.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import { localReleaseEnvironment, withReleaseSimulator } from "./bottega-ios-acceptance.ts";

const existing = "99999999-9999-4999-8999-999999999999";

it("checks the original build policy and never forwards a remote device connection", async () => {
  using home = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "m7-policy-"));
  const settings = {
    HOME: home.path,
    AGENT_DEVICE_DAEMON_BASE_URL: "https://example.invalid",
    AGENT_DEVICE_DAEMON_AUTH_TOKEN: "fixture",
    AGENT_DEVICE_CONFIG: "custom.json",
  };
  const local = await localReleaseEnvironment(settings);
  expect(local).not.toHaveProperty("AGENT_DEVICE_DAEMON_BASE_URL");
  expect(local).not.toHaveProperty("AGENT_DEVICE_DAEMON_AUTH_TOKEN");
  expect(local).not.toHaveProperty("AGENT_DEVICE_CONFIG");
  await expect(
    localReleaseEnvironment({ ...settings, T3_NATIVE_CLIENT_BUILD: "remote" }),
  ).rejects.toThrow(/remote/);
  NodeFS.mkdirSync(NodePath.join(home.path, ".config/t3-task-cache"), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(home.path, ".config/t3-task-cache/remote-only"), "");
  await expect(
    localReleaseEnvironment({ ...settings, T3_NATIVE_CLIENT_BUILD: "local" }),
  ).rejects.toThrow(/remote/);
});

function pool() {
  const devices = new Map([[existing, "Personal iPhone"]]);
  const paired = new Set([existing]);
  const booting = new Set<string>();
  const ready = new Set<string>();
  let counter = 0;
  const simctl = (...args: string[]) => {
    const [action, target = ""] = args;
    switch (action) {
      case "create": {
        const id = `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
        devices.set(id, target);
        return id;
      }
      case "list":
        return JSON.stringify({
          devices: { ios: Array.from(devices, ([udid, name]) => ({ udid, name })) },
        });
      case "boot":
        booting.add(target);
        return "";
      case "bootstatus":
        if (!booting.has(target)) throw new Error("Device not started");
        ready.add(target);
        return "";
      case "shutdown":
        booting.delete(target);
        ready.delete(target);
        if (target === existing || !devices.has(target)) throw new Error("Not an owned simulator");
        return "";
      case "delete":
        devices.delete(target);
        return "";
      default:
        throw new Error("Unexpected simulator operation");
    }
  };
  function run(journey: (id: string) => void) {
    let prepared = false;
    withReleaseSimulator(
      simctl,
      (id) => {
        if (!ready.has(id) || !prepared)
          throw new Error("M7 started before both inputs were ready");
        journey(id);
      },
      {
        prepare: () => {
          expect(booting.size).toBe(1);
          expect(ready.size).toBe(0);
          prepared = true;
        },
      },
    );
  }
  return { simctl, devices, paired, run };
}

it("starts unpaired after a failed run and waits for both the client and simulator", () => {
  const { devices, paired, run } = pool();
  expect(() =>
    run((id) => {
      paired.add(id);
      throw new Error("Input lost focus");
    }),
  ).toThrow("Input lost focus");
  run((id) => {
    expect(paired.has(id)).toBe(false);
    expect(devices.size).toBe(2);
  });
  expect([...devices]).toEqual([[existing, "Personal iPhone"]]);
});

it("refuses an ID that does not belong to the newly created simulator", () => {
  const { simctl, devices } = pool();
  expect(() =>
    withReleaseSimulator(
      (...args) => (args[0] === "create" ? existing : simctl(...args)),
      () => {
        throw new Error("Must not start");
      },
    ),
  ).toThrow(/ownership/);
  expect(devices.has(existing)).toBe(true);
});
