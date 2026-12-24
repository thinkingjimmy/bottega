/**
 * [INPUT]: A bound conversation's environmentId, threadId, focus trigger, and Space workbench card target.
 * [OUTPUT]: The collapsible third-column Chat pane beside Space's multi-tab creation area.
 * [POS]: Mirrors the Thread view's right preview panel by hosting the conversation on the right side of Space.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { T, useGT } from "gt-react";
import { MessageSquareIcon, XIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import ChatView from "~/components/ChatView";
import { BackgroundThreadContext } from "~/components/chat/backgroundThread";
import type { ChatComposerHandle } from "~/components/chat/ChatComposer";
import { Button } from "~/components/ui/button";
import { ComposerHandleContext } from "~/composerHandleContext";
import { useQuietThreadShell } from "~/state/entities";

export function SpaceChatPane({
  environmentId,
  threadId,
  focusSignal,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly focusSignal: number;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const threadRef = scopeThreadRef(environmentId, threadId);
  const shell = useQuietThreadShell(threadRef);
  const composerRef = useRef<ChatComposerHandle | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Focuses the embedded composer whenever Ask agent opens or switches the third-column chat.
  useEffect(() => {
    if (!shell || focusSignal < 0 || !threadId) return;
    const frame = window.requestAnimationFrame(() => {
      composerRef.current?.focusAtEnd();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusSignal, shell, threadId]);

  const loading = (
    <p role="status" className="p-3 text-sm text-muted-foreground">
      <T>Opening conversation…</T>
    </p>
  );

  return (
    <aside
      data-space-chat-pane={threadId}
      aria-label={gt`Conversation`}
      className="flex h-3/5 min-h-0 min-w-0 shrink-0 flex-col border-t border-border bg-background lg:h-auto lg:w-96 lg:min-w-80 lg:border-t-0 lg:border-s xl:w-112"
    >
      <div className="flex h-[var(--workspace-topbar-height)] min-h-[var(--workspace-topbar-height)] shrink-0 items-center gap-2 border-b border-border/70 px-3">
        <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {shell?.title || <T>Conversation</T>}
        </h2>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Close conversation`}
          onClick={onClose}
        >
          <XIcon className="size-4" />
        </Button>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <BackgroundThreadContext value>
          <ComposerHandleContext value={composerRef}>
            {shell ? (
              <ChatView
                key={`${environmentId}:${threadId}`}
                environmentId={environmentId}
                threadId={threadId}
                routeKind="server"
                embedded={{
                  hostRef: threadRef,
                  openToolDiff: () => {},
                  runShellCommand: () => {},
                }}
              />
            ) : (
              loading
            )}
          </ComposerHandleContext>
        </BackgroundThreadContext>
      </div>
    </aside>
  );
}
