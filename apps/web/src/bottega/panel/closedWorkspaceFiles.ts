/**
 * [INPUT]: A fresh directory listing and workspace roots for the affected file cards.
 * [OUTPUT]: Closed file cleanup scoped to a single checkout on one computer.
 * [POS]: File browser integration for the Closed menu and reopen shortcut.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { projectEntryPath } from "@t3tools/client-runtime/project-entry-path";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProjectListEntriesResult } from "@t3tools/contracts/project";

import { useClosedViewStore } from "~/closedViewStore";
import { readProject, readThreadShell } from "~/state/entities";

import { forgetClosedViews } from "./closedCardLifecycle";

function workspaceRoot(ref: ScopedThreadRef) {
  const shell = readThreadShell(ref);
  if (!shell) return undefined;
  return (
    shell.worktreePath ??
    readProject(scopeProjectRef(ref.environmentId, shell.projectId))?.workspaceRoot
  );
}

export function forgetMissingFiles(
  environmentId: EnvironmentId,
  cwd: string,
  directoryPath: string,
  listing: ProjectListEntriesResult,
  resolveRoot = workspaceRoot,
) {
  if (listing.truncated || !useClosedViewStore.getState().entries.length) return;
  const prefix = directoryPath ? `${directoryPath}/` : "";
  const children = new Set(listing.entries.map((item) => item.path));
  forgetClosedViews((entry) => {
    if (entry.kind !== "panel-tab" || entry.surface.kind !== "file" || entry.surface.attachment)
      return false;
    const { relativePath, targetThreadRef } = entry.surface;
    const ref = targetThreadRef ?? entry.threadRef;
    if (ref.environmentId !== environmentId || /^(?:\/|~[/\\]|[A-Za-z]:|\\)/.test(relativePath))
      return false;
    const path = projectEntryPath(relativePath);
    if (!path.startsWith(prefix)) return false;
    const slash = path.indexOf("/", prefix.length);
    const child = slash < 0 ? path : path.slice(0, slash);
    // A listing only describes immediate children. Preserve hidden Git internals and external paths.
    if (child === `${prefix}.git` || child === `${prefix}..` || child === `${prefix}.`)
      return false;
    return !children.has(child) && resolveRoot(ref) === cwd;
  });
}
