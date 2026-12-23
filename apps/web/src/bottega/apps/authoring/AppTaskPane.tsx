/**
 * [INPUT]: The task conversation started by a live App document and its environment.
 * [OUTPUT]: A compact task conversation beside the App with its ordinary approvals.
 * [POS]: Keeps the initiating document mounted while the user watches the task.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { Link, useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { lazy, Suspense } from "react";
import { BackgroundThreadContext } from "~/components/chat/backgroundThread";
import { Button } from "~/components/ui/button";
import { ComposerHandleContext } from "~/composerHandleContext";
import { useQuietThreadShell } from "~/state/entities";

const ChatView = lazy(() => import("~/components/ChatView"));

export function AppTaskPane({
  environmentId,
  threadId,
  close,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  close: () => void;
}) {
  const gt = useGT();
  const router = useRouter();
  const threadRef = scopeThreadRef(environmentId, threadId);
  const shell = useQuietThreadShell(threadRef);
  const params = { environmentId, threadId };
  const loading = (
    <p role="status" className="p-3 text-sm">
      <T>Opening conversation…</T>
    </p>
  );
  const openThread = () => {
    void router.navigate({ to: "/$environmentId/$threadId", params });
  };
  return (
    <aside
      data-side-chat-pane={threadId}
      aria-label={gt`App task`}
      className="flex h-3/5 min-h-0 min-w-0 flex-col border-t border-border lg:h-auto lg:w-[40%] lg:min-w-80 lg:border-t-0 lg:border-s"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-1">
        <Link
          className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
          to="/$environmentId/$threadId"
          params={params}
        >
          <T>App task</T>
        </Link>
        <Button size="icon-xs" variant="ghost" aria-label={gt`Close app task`} onClick={close}>
          <XIcon />
        </Button>
      </div>
      <BackgroundThreadContext value>
        <ComposerHandleContext value={null}>
          <Suspense fallback={loading}>
            {shell ? (
              <ChatView
                environmentId={environmentId}
                threadId={threadId}
                routeKind="server"
                // No thread panel hosts this pane, and both actions open the task's own thread.
                embedded={{
                  hostRef: threadRef,
                  openToolDiff: openThread,
                  runShellCommand: openThread,
                }}
              />
            ) : (
              loading
            )}
          </Suspense>
        </ComposerHandleContext>
      </BackgroundThreadContext>
    </aside>
  );
}
