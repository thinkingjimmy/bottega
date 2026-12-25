/**
 * [INPUT]: Active right-panel file surface, kept Office document surfaces, and host checkout metadata.
 * [OUTPUT]: Keyed FilePanel descriptors partitioned by effective checkout owner with scoped keptDocumentPaths.
 * [POS]: Prevents cross-checkout kept Office document paths from colliding or reading from the wrong workspace in grouped panels.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import type { RightPanelSurface } from "../../rightPanelStore";

export type FilePanelSurface = Extract<RightPanelSurface, { kind: "files" | "file" }>;
export type AttachmentFileSurface = Extract<RightPanelSurface, { kind: "file" }>;

export interface RightPanelFilePanelEntry {
  readonly panel: FilePanelSurface;
  readonly attachment: AttachmentFileSurface["attachment"];
  readonly key: string;
  readonly keptDocumentPaths: ReadonlyArray<string> | undefined;
}

const isAttachmentSurface = (surface: FilePanelSurface): boolean =>
  surface.kind === "file" && surface.attachment !== undefined;

function foreignTargetKeyOf(surface: FilePanelSurface, hostKey: string): string | null {
  if (surface.targetThreadRef === undefined) return null;
  const targetKey = scopedThreadKey(surface.targetThreadRef);
  return targetKey === hostKey ? null : targetKey;
}

/**
 * Partitions workspace FilePanels by effective checkout owner (`hostThreadRef` vs foreign
 * `targetThreadRef`) so each checkout only receives its own deduplicated `keptDocumentPaths`,
 * while keeping attachment surfaces in separate per-attachment panels.
 */
export function partitionRightPanelFilePanels(input: {
  readonly hostThreadRef: ScopedThreadRef;
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string | undefined;
  readonly hasHostWorkspace: boolean;
  readonly activeFile: FilePanelSurface | null;
  readonly keptIds: ReadonlyArray<string>;
  readonly keptSurfaces: ReadonlyArray<AttachmentFileSurface>;
}): ReadonlyArray<RightPanelFilePanelEntry> {
  const hostKey = scopedThreadKey(input.hostThreadRef);
  const keptWorkspace = input.keptSurfaces.filter((candidate) => !isAttachmentSurface(candidate));
  const keptAttachments = input.keptSurfaces.filter(isAttachmentSurface);

  const workspaceByOwner = new Map<
    string,
    {
      readonly foreignTargetKey: string | null;
      panel: FilePanelSurface;
      readonly paths: Set<string>;
    }
  >();

  for (const candidate of keptWorkspace) {
    const foreignTargetKey = foreignTargetKeyOf(candidate, hostKey);
    if (foreignTargetKey === null && !input.hasHostWorkspace) continue;
    const ownerKey = foreignTargetKey ?? hostKey;
    const existing = workspaceByOwner.get(ownerKey);
    if (existing) {
      existing.paths.add(candidate.relativePath);
    } else {
      workspaceByOwner.set(ownerKey, {
        foreignTargetKey,
        panel: candidate,
        paths: new Set([candidate.relativePath]),
      });
    }
  }

  if (input.activeFile && !isAttachmentSurface(input.activeFile)) {
    const foreignTargetKey = foreignTargetKeyOf(input.activeFile, hostKey);
    if (foreignTargetKey !== null || input.hasHostWorkspace) {
      const ownerKey = foreignTargetKey ?? hostKey;
      const existing = workspaceByOwner.get(ownerKey);
      if (existing) {
        existing.panel = input.activeFile;
      } else {
        workspaceByOwner.set(ownerKey, {
          foreignTargetKey,
          panel: input.activeFile,
          paths: new Set(),
        });
      }
    }
  }

  const attachmentSurfaces: ReadonlyArray<FilePanelSurface> =
    input.activeFile &&
    isAttachmentSurface(input.activeFile) &&
    !input.keptIds.includes(input.activeFile.id)
      ? [...keptAttachments, input.activeFile]
      : keptAttachments;

  const entries: Array<RightPanelFilePanelEntry> = [];
  for (const group of workspaceByOwner.values()) {
    entries.push({
      panel: group.panel,
      attachment: undefined,
      key: `${input.environmentId}:${
        group.foreignTargetKey !== null ? `target:${group.foreignTargetKey}` : input.workspaceRoot
      }`,
      keptDocumentPaths: [...group.paths].toSorted(),
    });
  }
  for (const panel of attachmentSurfaces) {
    const attachment = panel.kind === "file" ? panel.attachment : undefined;
    entries.push({
      panel,
      attachment,
      key: `${input.environmentId}:attachment:${attachment?.id ?? panel.id}`,
      keptDocumentPaths: undefined,
    });
  }

  return entries.toSorted((left, right) =>
    left.key < right.key ? -1 : left.key > right.key ? 1 : 0,
  );
}
