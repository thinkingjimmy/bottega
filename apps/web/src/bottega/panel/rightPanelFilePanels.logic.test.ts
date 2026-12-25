/**
 * [INPUT]: Synthetic host and foreign checkout file surfaces with colliding and distinct Office paths.
 * [OUTPUT]: Unit test assertions verifying checkout-scoped keptDocumentPaths partitioning and panel keys.
 * [POS]: Regression guard for grouped right-panel kept Office documents across multiple checkouts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import type { RightPanelSurface } from "../../rightPanelStore";
import { partitionRightPanelFilePanels } from "./rightPanelFilePanels.logic";

type FileSurface = Extract<RightPanelSurface, { kind: "file" }>;

const envA = EnvironmentId.make("env-a");
const hostRef = { environmentId: envA, threadId: ThreadId.make("host") };
const checkoutARef = { environmentId: envA, threadId: ThreadId.make("checkout-a") };
const checkoutBRef = { environmentId: envA, threadId: ThreadId.make("checkout-b") };

function docSurface(
  id: FileSurface["id"],
  relativePath: string,
  targetThreadRef?: typeof hostRef,
): FileSurface {
  return {
    id,
    kind: "file",
    relativePath,
    revealLine: null,
    revealRequestId: 0,
    ...(targetThreadRef ? { targetThreadRef } : {}),
  };
}

describe("partitionRightPanelFilePanels", () => {
  it("scopes kept Office document paths to each owning checkout without duplicates or cross-checkout leaks", () => {
    const hostDoc = docSurface("file:host:report", "report.docx");
    const checkoutADoc = docSurface("file:a:report", "report.docx", checkoutARef);
    const checkoutBDoc = docSurface("file:b:notes", "notes.docx", checkoutBRef);
    const panels = partitionRightPanelFilePanels({
      hostThreadRef: hostRef,
      environmentId: envA,
      workspaceRoot: "/repo/host",
      hasHostWorkspace: true,
      activeFile: checkoutADoc,
      keptIds: [checkoutADoc.id, hostDoc.id, checkoutBDoc.id],
      keptSurfaces: [checkoutADoc, hostDoc, checkoutBDoc],
    });

    expect(panels).toHaveLength(3);
    expect(
      panels.map((entry) => ({
        panelId: entry.panel.id,
        key: entry.key,
        keptDocumentPaths: entry.keptDocumentPaths,
      })),
    ).toEqual([
      {
        panelId: hostDoc.id,
        key: "env-a:/repo/host",
        keptDocumentPaths: ["report.docx"],
      },
      {
        panelId: checkoutADoc.id,
        key: "env-a:target:env-a:checkout-a",
        keptDocumentPaths: ["report.docx"],
      },
      {
        panelId: checkoutBDoc.id,
        key: "env-a:target:env-a:checkout-b",
        keptDocumentPaths: ["notes.docx"],
      },
    ]);
  });

  it("merges explicit host targetThreadRef tabs with untargeted host tabs under one panel", () => {
    const untargeted = docSurface("file:host:a", "a.docx");
    const explicitHost = docSurface("file:host:b", "b.docx", hostRef);
    const panels = partitionRightPanelFilePanels({
      hostThreadRef: hostRef,
      environmentId: envA,
      workspaceRoot: "/repo/host",
      hasHostWorkspace: true,
      activeFile: explicitHost,
      keptIds: [explicitHost.id, untargeted.id],
      keptSurfaces: [explicitHost, untargeted],
    });

    expect(panels).toHaveLength(1);
    expect(panels[0]).toMatchObject({
      panel: explicitHost,
      key: "env-a:/repo/host",
      keptDocumentPaths: ["a.docx", "b.docx"],
    });
  });

  it("keeps foreign checkout documents mounted even when the host has no workspace", () => {
    const foreignDoc = docSurface("file:a:deck", "deck.pptx", checkoutARef);
    const panels = partitionRightPanelFilePanels({
      hostThreadRef: hostRef,
      environmentId: envA,
      workspaceRoot: undefined,
      hasHostWorkspace: false,
      activeFile: null,
      keptIds: [foreignDoc.id],
      keptSurfaces: [foreignDoc],
    });

    expect(panels).toHaveLength(1);
    expect(panels[0]).toMatchObject({
      panel: foreignDoc,
      key: "env-a:target:env-a:checkout-a",
      keptDocumentPaths: ["deck.pptx"],
    });
  });
});
