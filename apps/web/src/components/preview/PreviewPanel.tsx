/**
 * [INPUT]: A thread's active preview session, viewer grants, and panel placement.
 * [OUTPUT]: The preview panel with interactive or read-only content.
 * [POS]: Mounts the active preview inside the thread's right panel.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react";
import { AuthOrchestrationReadScope, AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewAnnotationPayload } from "@t3tools/contracts/ipc";

import type { ComposerImageAttachment } from "~/composerDraftStore";
import { ServerBrowserSurface } from "~/browser/ServerBrowserSurface";
import { usePreviewAvailable } from "~/browser/previewRuntime";
import { useThreadPreviewState } from "~/previewStateStore";
import { useEnvironmentScope } from "~/state/session";

import { PreviewPanelShell, type PreviewPanelMode } from "./PreviewPanelShell";
import { PreviewView } from "./PreviewView";

interface Props {
  mode: PreviewPanelMode;
  threadRef: ScopedThreadRef;
  tabId?: string | null;
  configuredUrls?: ReadonlyArray<string> | undefined;
  visible: boolean;
  // bottega: Support multi-column cards with independent layout sync, action routing, and flush framing.
  cardEmbedded?: boolean;
  layoutVersion?: string | number | undefined;
  actionBusActive?: boolean;
  onSendAnnotation?: (
    annotation: PreviewAnnotationPayload,
    image: ComposerImageAttachment | null,
  ) => void;
}

export function PreviewPanel({
  mode,
  threadRef,
  tabId,
  configuredUrls,
  visible,
  // bottega: Forward Multi-column card framing, layout version, and active action-bus ownership.
  cardEmbedded = false,
  layoutVersion,
  actionBusActive = true,
  onSendAnnotation,
}: Props) {
  const available = usePreviewAvailable(threadRef.environmentId);
  const gt = useGT();
  const canOperatePreview = useEnvironmentScope(threadRef.environmentId, AuthPreviewOperateScope);
  // bottega: A reader can join a Design stream that already belongs to this thread's panel.
  const canReadPreview = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationReadScope);
  const sessions = useThreadPreviewState(threadRef).sessions;
  const session = tabId ? sessions[tabId] : undefined;
  if (
    available &&
    !canOperatePreview &&
    canReadPreview &&
    session?.runtime === "server" &&
    session.artifactItemId !== undefined
  ) {
    return (
      <PreviewPanelShell mode={mode}>
        <ServerBrowserSurface
          environmentId={threadRef.environmentId}
          threadId={threadRef.threadId}
          tabId={session.tabId}
          visible={visible}
          followSize={false}
          showHalo={false}
          className="min-h-0 flex-1"
        />
      </PreviewPanelShell>
    );
  }
  if (!canOperatePreview || !available) {
    return (
      <PreviewPanelShell mode={mode}>
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="max-w-sm text-sm text-muted-foreground">
            {canOperatePreview
              ? gt`Preview is only available in the Bottega desktop app.`
              : gt`Pair this client again with preview access to control browser previews.`}
          </p>
        </div>
      </PreviewPanelShell>
    );
  }

  return (
    <PreviewPanelShell mode={mode}>
      <PreviewView
        threadRef={threadRef}
        {...(tabId !== undefined ? { tabId } : {})}
        configuredUrls={configuredUrls}
        visible={visible}
        // bottega: Forward Multi-column card framing, layout version, and action routing to PreviewView.
        cardEmbedded={cardEmbedded}
        {...(layoutVersion !== undefined ? { layoutVersion } : {})}
        actionBusActive={actionBusActive}
        {...(onSendAnnotation ? { onSendAnnotation } : {})}
      />
    </PreviewPanelShell>
  );
}
