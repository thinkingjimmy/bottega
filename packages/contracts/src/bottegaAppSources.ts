/**
 * [INPUT]: Verified project App identities and persisted per-App model overrides.
 * [OUTPUT]: Canonical source keys shared by settings, logs and task origins.
 * [POS]: Host-only App identity helpers. No component from the sandbox supplies a key.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ModelSelection } from "./modelSelection.ts";

export type AppSource = {
  readonly projectId: string;
  readonly appId: string;
  readonly installed?: {
    readonly ownerSource: string;
    readonly installationId: string;
    readonly bindingId: string;
  };
};

export function appSourceKey({ projectId, appId, installed }: AppSource) {
  return JSON.stringify(
    installed
      ? [
          "v2",
          "installedProject",
          projectId,
          appId,
          installed.ownerSource,
          installed.installationId,
          installed.bindingId,
        ]
      : ["v2", "project", projectId, appId],
  );
}

export function migrateAppOverrides(entries: Readonly<Record<string, ModelSelection>>) {
  const next = { ...entries };
  for (const [key, value] of Object.entries(entries)) {
    let tuple: unknown;
    try {
      tuple = JSON.parse(key);
    } catch {
      continue;
    }
    if (
      !Array.isArray(tuple) ||
      tuple.length !== 2 ||
      !tuple.every((v: unknown) => typeof v === "string" && v.length)
    )
      continue;
    const destination = appSourceKey({ projectId: tuple[0], appId: tuple[1] });
    next[destination] ??= value;
    delete next[key];
  }
  return next;
}
