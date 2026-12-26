/**
 * [INPUT]: Synthetic environment targets and the source-locale message resolver.
 * [OUTPUT]: Unit test coverage for scopedSwitch multi-environment state, notes, details, and write filtering.
 * [POS]: Verifies Bottega's scopedSwitch helper in packages/client-runtime.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { mSource } from "gt-i18n";
import { describe, expect, it } from "vite-plus/test";

import type { MatrixEnvironment } from "../environmentMatrix.ts";
import { scopedSwitch, type SwitchTarget } from "./scopedSwitch.ts";

function env(id: string, label: string): MatrixEnvironment {
  return { environmentId: EnvironmentId.make(id), label, machine: "laptop", online: true };
}

function target(
  environment: MatrixEnvironment,
  on: boolean,
  blocked: { readonly on?: string | null; readonly off?: string | null } = {},
): SwitchTarget<MatrixEnvironment> {
  return {
    environment,
    on,
    blocked: { on: blocked.on ?? null, off: blocked.off ?? null },
  };
}

describe("scopedSwitch", () => {
  it("reports uniform on/off states and writes only to environments that change", () => {
    const mac = env("local", "Mac");
    const box = env("box", "Linux");
    const allOn = scopedSwitch([target(mac, true), target(box, true)], mSource);
    expect(allOn.value).toBe(true);
    expect(allOn.mixed).toBe(false);
    expect(allOn.note).toBeNull();
    expect(allOn.details).toBeNull();
    expect(allOn.disabled).toBe(false);
    expect(allOn.writes(true)).toEqual([]);
    expect(allOn.writes(false)).toEqual([mac, box]);
  });

  it("reports mixed states as off with per-environment details and turns on differing targets", () => {
    const mac = env("local", "Mac");
    const box = env("box", "Linux");
    const mixed = scopedSwitch([target(mac, true), target(box, false)], mSource);
    expect(mixed.value).toBe(false);
    expect(mixed.mixed).toBe(true);
    expect(mixed.note).toBe("Mixed · off on Linux");
    expect(mixed.details).toBe("Mac: On\nLinux: Off");
    expect(mixed.writes(true)).toEqual([box]);
    expect(mixed.writes(false)).toEqual([mac]);
  });

  it("excludes stuck environments from writes and surfaces a single shared block reason", () => {
    const mac = env("local", "Mac");
    const box = env("box", "Linux");
    const locked = scopedSwitch(
      [
        target(mac, false, { on: "Managed by policy" }),
        target(box, false, { on: "Managed by policy" }),
      ],
      mSource,
    );
    expect(locked.disabled).toBe(true);
    expect(locked.value).toBe(false);
    expect(locked.note).toBe("Managed by policy");
    expect(locked.details).toBeNull();
    expect(locked.writes(true)).toEqual([]);
  });

  it("reports partially blocked environments while keeping movable ones writable", () => {
    const mac = env("local", "Mac");
    const box = env("box", "Linux");
    const partial = scopedSwitch(
      [target(mac, true), target(box, false, { on: "Read-only" })],
      mSource,
    );
    expect(partial.disabled).toBe(false);
    expect(partial.value).toBe(true);
    expect(partial.mixed).toBe(false);
    expect(partial.note).toBe("Can't change Linux");
    expect(partial.details).toBe("Linux: Read-only");
    expect(partial.writes(false)).toEqual([mac]);
  });
});
