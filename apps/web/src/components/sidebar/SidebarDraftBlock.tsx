/**
 * [INPUT]: Unsent composer drafts, project details, and sidebar status components.
 * [OUTPUT]: New-thread draft rows sized to their visible lines, with status and optional branch and timestamp.
 * [POS]: Renders standalone drafts in the sidebar before they become threads.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import { contextMenuPositionOf, contextMenuSourceOf } from "../../contextMenuSource";
import { assistantCitationsToPlainText } from "@t3tools/shared/assistantCitations";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import { T, useGT, useMessages, plural, part } from "gt-react";
// bottega: Use the sidebar icon set.
import { EllipsisIcon } from "~/bottega/icons";
import {
  memo,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { useShallow } from "zustand/react/shallow";
import { terminalContextDisplayLabels } from "~/lib/terminalContext";
import { cn } from "~/lib/utils";
import { markdownProseDirection, textDirection } from "~/textDirection";
import { resolveSidebarRowAccessibility, setFileDragActive } from "../Sidebar.logic";
import { usePendingKeyOwners } from "../chat/pendingKeys";
import { makeWorkspaceFileDropHandlers } from "../chat/workspaceFileDrop";
import { ProjectFavicon, type ProjectFaviconProject } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { MiddleTruncate } from "../ui/middle-truncate";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  composerDraftHasUserContent,
  DraftId,
  useComposerDraftStore,
  type ComposerThreadDraftState,
  type DraftSessionState,
} from "../../composerDraftStore";
// bottega: Keep unsent Base third-column drafts scoped to their table instead of listing them in the main sidebar.
import { isBaseTableDraftLogicalKey } from "../../bottega/base/baseChatStore.logic";
import {
  SIDEBAR_DRAFT_STATUS,
  SidebarDraftTimestamp,
  SidebarStatusLabel,
} from "./SidebarThreadRow";
const EMPTY_PROJECTS: ReadonlyArray<EnvironmentProject> = [];

const SidebarDraftRow = memo(function SidebarDraftRow(props: {
  draftId: DraftId;
  composer: ComposerThreadDraftState | null;
  fallbackLabel: string | null;
  session: DraftSessionState;
  project: ProjectFaviconProject | null;
  projectIconFallbacks: ReadonlyArray<ProjectFaviconProject>;
  projectDisplayName: string | null;
  isActive: boolean;
  onNavigate: (draftId: DraftId) => void;
  onContextMenu: (
    draftId: DraftId,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  onFileDrop: (draftId: DraftId, files: File[]) => void;
}) {
  const { composer, draftId, onContextMenu, onFileDrop, onNavigate } = props;
  const gt = useGT();
  const messages = useMessages();
  const trimmedBranch = props.session.branch?.trim() || null;
  const branch = trimmedBranch === "main" ? null : trimmedBranch;
  const terminalLabels = terminalContextDisplayLabels(composer?.terminalContexts ?? [], messages);
  const promptPreview =
    assistantCitationsToPlainText(
      composerFileLinksToPlainText(
        replaceComposerContextReferences(
          composer?.prompt ?? "",
          (occurrence) =>
            (occurrence.kind === "terminal"
              ? terminalLabels.get(occurrence.contextId)
              : undefined) ?? occurrence.label,
        ),
      ),
    )
      .trim()
      .split("\n", 1)[0] ?? "";
  // images mirrors persistedAttachments once rehydration finishes; before
  // that only the persisted list is populated, hence max not sum.
  const attachmentCount =
    Math.max(composer?.images.length ?? 0, composer?.persistedAttachments.length ?? 0) +
    (composer?.files.length ?? 0) +
    (composer?.terminalContexts.length ?? 0) +
    (composer?.previewAnnotations.length ?? 0) +
    (composer?.reviewComments.length ?? 0);
  const preview =
    promptPreview.length > 0
      ? promptPreview
      : attachmentCount === 0 && props.fallbackLabel !== null
        ? props.fallbackLabel
        : gt`${plural(
            { count: attachmentCount },
            {
              one: part`${{ count: attachmentCount }} attachment`,
              other: part`${{ count: attachmentCount }} attachments`,
            },
          )}`;
  const accessibility = resolveSidebarRowAccessibility({
    title: preview,
    statusLabel: gt`Unsent draft`,
    projectDisplayName: props.projectDisplayName,
    isActive: props.isActive,
  });
  const handleActivate = () => onNavigate(draftId);
  const handleKeyDown = (event: ReactKeyboardEvent) => {
    // The touch menu button handles its own keyboard activation.
    if ((event.target as HTMLElement).closest("button")) return;
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      onContextMenu(draftId, { x: rect.left, y: rect.bottom }, "keyboard");
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onNavigate(draftId);
    }
  };
  const handleContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    onContextMenu(draftId, contextMenuPositionOf(event), contextMenuSourceOf(event));
  };
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const fileDropHandlers = makeWorkspaceFileDropHandlers({
    setDragActive: (active) => setFileDragActive(setIsFileDragOver, active),
    addFiles: (files) => onFileDrop(draftId, files),
    addFolders: () => {},
  });
  return (
    <li className="list-none py-0.5">
      <div
        role="button"
        tabIndex={0}
        data-sidebar-row={`draft:${draftId}`}
        aria-label={accessibility.label}
        aria-current={accessibility.current}
        data-testid="sidebar-draft-row"
        className={cn(
          // bottega: Expose the sidebar-row group so hover/focus reveals the draft timestamp.
          "group/sidebar-row relative w-full cursor-pointer overflow-hidden rounded-md text-left text-sidebar-foreground outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          props.isActive
            ? "bg-sidebar-row-active light:ring-1 light:ring-inset light:ring-sidebar-border/70 forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
            : "bg-transparent hover:bg-sidebar-row-hover",
          isFileDragOver && "ring-1 ring-inset ring-primary/70",
        )}
        {...fileDropHandlers}
        onClick={handleActivate}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
      >
        {/* bottega: Size draft cards to their visible lines instead of pinning 3-line height. */}
        <div className="relative z-10 px-(--sidebar-row-content-inset) py-(--sidebar-content-inset)">
          <div className="relative flex h-5 min-w-0 items-center gap-(--sidebar-control-gap)">
            {props.project ? (
              <ProjectFavicon
                project={props.project}
                fallbackProjects={props.projectIconFallbacks}
                className="size-4 shrink-0"
              />
            ) : null}
            <span
              className="min-w-0 flex-1 truncate text-xs text-secondary-label"
              dir={props.projectDisplayName ? textDirection(props.projectDisplayName) : undefined}
            >
              {props.projectDisplayName}
            </span>
            {/* bottega: Match the status slot of a persisted thread card. */}
            <SidebarStatusLabel
              icon={SIDEBAR_DRAFT_STATUS.icon}
              className={SIDEBAR_DRAFT_STATUS.className}
            >
              {messages(SIDEBAR_DRAFT_STATUS.label)}
            </SidebarStatusLabel>
            {/* bottega: Keep the draft context menu within reach on touch screens. */}
            <span className="hidden h-5 shrink-0 items-center pointer-coarse:flex">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="icon-micro"
                      variant="ghost-muted"
                      aria-label={gt`More actions for ${{ label: preview }}`}
                      aria-haspopup="menu"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleContextMenu(event);
                      }}
                    />
                  }
                >
                  <EllipsisIcon aria-hidden />
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <T>More</T>
                </TooltipPopup>
              </Tooltip>
            </span>
          </div>
          <div
            className="mt-1 truncate text-start text-sm font-medium text-foreground/90"
            dir={markdownProseDirection(preview)}
          >
            {preview}
          </div>
          {branch ? (
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-secondary-label">
              <span className="flex min-w-0 flex-1">
                <MiddleTruncate value={branch} showTitle={false} />
              </span>
              <SidebarDraftTimestamp timestamp={props.session.createdAt} />
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
});

interface SidebarDraftRowData {
  draftId: DraftId;
  session: DraftSessionState;
  composer: ComposerThreadDraftState | null;
}

export const SidebarDraftBlock = memo(function SidebarDraftBlock(props: {
  projectByKey: ReadonlyMap<string, EnvironmentProject>;
  projectIconFallbacksByKey?: ReadonlyMap<string, ReadonlyArray<EnvironmentProject>>;
  projectDisplayNameByKey: ReadonlyMap<string, string>;
  scopedProjectKeys: ReadonlySet<string> | null;
  excludedEnvironmentIds?: ReadonlySet<string>;
  routeDraftId: string | null;
  onNavigateToDraft: (draftId: DraftId) => void;
  onDraftContextMenu: (
    draftId: DraftId,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  onFileDropDraft: (draftId: DraftId, files: File[]) => void;
}) {
  const pendingOwners = usePendingKeyOwners();
  const gt = useGT();
  const [frozenActive, setFrozenActive] = useState<{
    routeDraftId: string | null;
    row: SidebarDraftRowData | null;
  }>({ routeDraftId: null, row: null });
  const freezePending = frozenActive.routeDraftId !== props.routeDraftId;
  const draftThreadsByThreadKey = useComposerDraftStore((store) => store.draftThreadsByThreadKey);
  const draftsByThreadKey = useComposerDraftStore(
    useShallow((store) =>
      Object.fromEntries(
        // The open draft shows its frozen composer, so its keystrokes need no render here.
        Object.keys(store.draftThreadsByThreadKey).flatMap((key) =>
          key === props.routeDraftId && !freezePending && !pendingOwners.has(key)
            ? []
            : [[key, store.draftsByThreadKey[key]] as const],
        ),
      ),
    ),
  );
  if (freezePending) {
    let row: SidebarDraftRowData | null = null;
    if (props.routeDraftId !== null) {
      const draftId = DraftId.make(props.routeDraftId);
      const session = draftThreadsByThreadKey[draftId];
      const composer = draftsByThreadKey[draftId];
      row =
        session &&
        session.promotedTo == null &&
        // bottega: Keep Base third-column drafts excluded even if their draftId matches routeDraftId.
        !isBaseTableDraftLogicalKey(session.logicalProjectKey) &&
        composer &&
        composerDraftHasUserContent(composer)
          ? { draftId, session, composer }
          : null;
    }
    setFrozenActive({ routeDraftId: props.routeDraftId, row });
  }
  const drafts = (() => {
    const rows: SidebarDraftRowData[] = [];
    for (const [draftKey, session] of Object.entries(draftThreadsByThreadKey)) {
      if (session.promotedTo != null || props.excludedEnvironmentIds?.has(session.environmentId)) {
        continue;
      }
      // bottega: Exclude Base third-column drafts from the global sidebar draft list.
      if (isBaseTableDraftLogicalKey(session.logicalProjectKey)) {
        continue;
      }
      if (
        props.scopedProjectKeys !== null &&
        !props.scopedProjectKeys.has(`${session.environmentId}:${session.projectId}`)
      ) {
        continue;
      }
      if (draftKey === props.routeDraftId) {
        if (frozenActive.routeDraftId === draftKey && frozenActive.row !== null) {
          rows.push(frozenActive.row);
        } else if (pendingOwners.has(draftKey)) {
          rows.push({
            draftId: DraftId.make(draftKey),
            session,
            composer: draftsByThreadKey[draftKey] ?? null,
          });
        }
        continue;
      }
      const composer = draftsByThreadKey[draftKey] ?? null;
      if (!pendingOwners.has(draftKey) && (!composer || !composerDraftHasUserContent(composer))) {
        continue;
      }
      rows.push({ draftId: DraftId.make(draftKey), session, composer });
    }
    rows.sort((left, right) => right.session.createdAt.localeCompare(left.session.createdAt));
    return rows;
  })();
  return drafts.map(({ composer, draftId, session }) => {
    const projectKey = `${session.environmentId}:${session.projectId}`;
    return (
      <SidebarDraftRow
        key={draftId}
        draftId={draftId}
        composer={composer}
        fallbackLabel={pendingOwners.has(draftId) ? gt`API key` : null}
        session={session}
        project={props.projectByKey.get(projectKey) ?? null}
        projectIconFallbacks={props.projectIconFallbacksByKey?.get(projectKey) ?? EMPTY_PROJECTS}
        projectDisplayName={props.projectDisplayNameByKey.get(projectKey) ?? null}
        isActive={draftId === props.routeDraftId}
        onNavigate={props.onNavigateToDraft}
        onContextMenu={props.onDraftContextMenu}
        onFileDrop={props.onFileDropDraft}
      />
    );
  });
});
