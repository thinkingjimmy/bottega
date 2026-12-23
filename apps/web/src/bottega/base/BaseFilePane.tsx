/**
 * [INPUT]: Owning environment/project workspaceRoot, selected project-relative file path, and layout presentation mode.
 * [OUTPUT]: Side split or overlay file preview/editor pane powered by Bottega's native FilePreviewPanel.
 * [POS]: Opens project files in place beside Base on full-page Base, Space tabs, app windows, and cross-project panel fallbacks.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { splitProjectFilePath } from "@t3tools/contracts/bottega";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { useGT } from "gt-react";
import { FileTextIcon, XIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { primaryServerKeybindingsAtom, serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { bridgeRpc } from "../apps/appRpc";
import {
  StandaloneNavigationContext,
  standaloneWorkspaceRelativePath,
  type StandaloneNavigationController,
} from "./standaloneWorkspaceNavigation";

const FilePreviewPanel = lazy(() => import("~/components/files/FilePreviewPanel"));

export function BaseFilePane({
  environmentId,
  projectId,
  workspaceRoot,
  projectName,
  relativePath,
  presentation = "split",
  reserveRightSpace = "none",
  onSelectPath,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly workspaceRoot: string;
  readonly projectName: string;
  readonly relativePath: string | null;
  readonly presentation?: "split" | "overlay";
  readonly reserveRightSpace?: "none" | "md" | "always";
  readonly onSelectPath: (nextPath: string | null) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom) ?? DEFAULT_RESOLVED_KEYBINDINGS;
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const availableEditors = serverConfig?.availableEditors ?? [];
  const [folderTrail, setFolderTrail] = useState<string | undefined>(undefined);
  const [dirtyPaths, setDirtyPaths] = useState<ReadonlySet<string>>(() => new Set());
  const resolveProjectFile = useAtomCommand(bridgeRpc.resolveProjectFile, { reportFailure: false });
  const navigationRequestId = useRef(0);
  const activeNavigationScopeRef = useRef<string | null>(null);
  const navigationScopeKey = `${environmentId}\0${projectId}\0${workspaceRoot}\0${relativePath ?? ""}`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Track active file/workspace scope and invalidate pending standalone resolutions on change or unmount.
  useLayoutEffect(() => {
    activeNavigationScopeRef.current = navigationScopeKey;
    return () => {
      activeNavigationScopeRef.current = null;
      navigationRequestId.current += 1;
    };
  }, [navigationScopeKey]);

  const openVerifiedProjectFile = (nextPath: string, requestId: number) => {
    const normalized = standaloneWorkspaceRelativePath(nextPath, workspaceRoot);
    if (normalized === null) return;
    const requestScopeKey = navigationScopeKey;
    void resolveProjectFile({
      environmentId,
      input: { projectId, path: normalized },
    }).then((result) => {
      if (
        navigationRequestId.current !== requestId ||
        activeNavigationScopeRef.current !== requestScopeKey
      ) {
        return;
      }
      if (result._tag === "Success" && result.value.status === "ok" && result.value.relativePath) {
        setFolderTrail(undefined);
        onSelectPath(result.value.relativePath);
      }
    });
  };

  const standaloneNavigation: StandaloneNavigationController = {
    begin: () => ++navigationRequestId.current,
    isCurrent: (token) =>
      navigationRequestId.current === token &&
      activeNavigationScopeRef.current === navigationScopeKey,
    open: (nextPath, token) => {
      openVerifiedProjectFile(nextPath, token);
    },
  };

  const handleClose = () => {
    navigationRequestId.current += 1;
    onClose();
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Close the file pane on Escape unless focus is inside an editable control.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.closest("[contenteditable='true']"))
      ) {
        return;
      }
      navigationRequestId.current += 1;
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const { name, directory } = relativePath
    ? splitProjectFilePath(relativePath)
    : { name: projectName, directory: "" };

  return (
    <aside
      aria-label={gt`Project file preview`}
      data-base-file-pane=""
      data-base-file-presentation={presentation}
      className={
        presentation === "overlay"
          ? "absolute inset-0 z-30 flex min-h-0 min-w-0 flex-col bg-background"
          : "flex min-h-0 min-w-0 shrink-0 flex-col border-s border-border bg-background w-[420px] xl:w-[500px] max-w-[52%]"
      }
    >
      <div
        className={cn(
          "flex h-[var(--workspace-topbar-height)] min-h-[var(--workspace-topbar-height)] shrink-0 items-center justify-between gap-2 border-b border-border/70 pl-3",
          reserveRightSpace === "always"
            ? "pr-11"
            : reserveRightSpace === "md"
              ? "pr-2 md:pr-11"
              : "pr-2",
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <FileTextIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
                <span className="truncate text-sm font-medium text-foreground">{name}</span>
                {directory ? (
                  <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                    {directory}
                  </span>
                ) : null}
              </div>
            }
          />
          <TooltipPopup side="bottom" variant="path">
            {relativePath ?? workspaceRoot}
          </TooltipPopup>
        </Tooltip>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Close file preview`}
          onClick={handleClose}
        >
          <XIcon className="size-4" />
        </Button>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <Suspense
          fallback={
            <div className="grid min-h-0 flex-1 place-items-center">
              <Spinner className="size-5" />
            </div>
          }
        >
          <StandaloneNavigationContext value={standaloneNavigation}>
            <FilePreviewPanel
              key={`${environmentId}:${workspaceRoot}`}
              environmentId={environmentId}
              cwd={workspaceRoot}
              projectName={projectName}
              projectId={projectId}
              relativePath={relativePath}
              keybindings={keybindings}
              availableEditors={availableEditors}
              openInShortcutEnabled={false}
              revealLine={null}
              revealRequestId={0}
              onOpenFile={(nextPath) => {
                openVerifiedProjectFile(nextPath, standaloneNavigation.begin());
              }}
              onNavigateFolder={(nextPath, nextTrail) => {
                navigationRequestId.current += 1;
                setFolderTrail(nextTrail || undefined);
                onSelectPath(nextPath === "" ? null : nextPath);
              }}
              folderTrail={folderTrail}
              onPendingChange={(path, pending) => {
                setDirtyPaths((current) => {
                  const has = current.has(path);
                  if (has === pending) return current;
                  const next = new Set(current);
                  if (pending) next.add(path);
                  else next.delete(path);
                  return next;
                });
              }}
              selectedFilePending={relativePath !== null && dirtyPaths.has(relativePath)}
              workspaceMutationId={null}
            />
          </StandaloneNavigationContext>
        </Suspense>
      </div>
    </aside>
  );
}
