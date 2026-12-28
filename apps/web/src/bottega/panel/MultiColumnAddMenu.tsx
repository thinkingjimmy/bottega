/**
 * [INPUT]: Multi-column deck quotas, availability flags, optional MultiColumnGroupContext, browser profiles, thread/group artifacts, and surface open/restore callbacks.
 * [OUTPUT]: MultiColumnAddMenu rendering the + Add pill button and its quota-aware dropdown menu with group-wide artifact/PR aggregation and Option B checkout submenus.
 * [POS]: Replaces the third-column toggle button when Labs Workspace layout is set to Multi-column.
 * [PROTOCOL]: Update this header when making changes.
 */

import { visibleThreadPullRequests } from "@t3tools/client-runtime/thread-pull-requests";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useAtomValue } from "@effect/atom-react";
import { deriveThreadArtifacts } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { OpenArtifactSummary } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { useNavigate } from "@tanstack/react-router";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { T, useGT, useMessages } from "gt-react";
import {
  Bot,
  BoxesIcon,
  FileDiff,
  Files,
  Globe2,
  MessagesSquare,
  PlusIcon,
  Smartphone,
  TerminalSquare,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { AppPanelMenu, type AppPanelTarget } from "~/bottega/apps/appNavigation";
import { openArtifactList } from "~/bottega/apps/appRpc";
import { artifactTypeIcons } from "~/bottega/artifacts/artifactTypeIcons";
import {
  groupArtifactCardItemId,
  useOpenArtifact,
  useOpenGroupArtifact,
} from "~/bottega/artifacts/openArtifactPreview";
import { isVisiblePanelLauncherAction } from "~/bottega/featureVisibility";
import { rememberOpenArtifactSummary } from "~/bottega/space/spaceArtifactSummaryCache.logic";
import { useBrowserDefaults } from "~/browser/browserDefaults";
import {
  PULL_REQUEST_STATE_PRESENTATION,
  PullRequestGlyph,
} from "~/components/pullRequest/pullRequestIcons";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import type { ShortcutMatchContext } from "~/keybindings";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { useTimelineVisibleTurnItems } from "~/state/entities";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentScope, useEnvironmentsWithScope } from "~/state/session";

import {
  resolveAddMenuState,
  type MultiColumnCard,
  type MultiColumnDeck,
  type MultiColumnSingletonStatus,
} from "./multiColumnDeck.logic";
import {
  aggregateGroupLinkedItems,
  collectGroupEnvironmentIds,
  deriveMultiColumnGroupArtifacts,
  deriveMultiColumnGroupPullRequests,
  resolveMultiColumnGroupCheckoutAction,
  type MultiColumnGroupArtifactEntry,
  type MultiColumnGroupCheckoutAction,
  type MultiColumnGroupCheckoutTool,
  type MultiColumnGroupPullRequestEntry,
  type OpenArtifactListByEnvironment,
} from "./multiColumnGroupAdd.logic";
import type { MultiColumnGroupContext } from "./multiColumnGroupTypes";
import { PanelPickerPopup, type PanelPickerItem } from "./PanelPicker";
import { useRightPanelNewShortcut } from "./useRightPanelNewShortcut";

const listedGroupOpenArtifacts = environmentAtomList(
  "bottega:multi-column-group:open-artifacts",
  (environmentId) => openArtifactList({ environmentId, input: {} }),
);

const EMPTY_OPEN_ARTIFACTS: ReadonlyArray<OpenArtifactSummary> = [];

function extractPreviewUrlArtifactId(snapshot: PreviewSessionSnapshot | undefined): string | null {
  if (!snapshot?.artifactItemId || !("url" in snapshot.navStatus)) return null;
  try {
    const parsed = new URL(snapshot.navStatus.url);
    const match = /^\/a\/(art_[0-9a-z]{10,40})$/.exec(parsed.pathname);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function pullRequestEntryPresentation(entry: MultiColumnGroupPullRequestEntry) {
  if (entry.state === "merged") return PULL_REQUEST_STATE_PRESENTATION.merged;
  if (entry.state === "closed") return PULL_REQUEST_STATE_PRESENTATION.closed;
  if (entry.isDraft) return PULL_REQUEST_STATE_PRESENTATION.draft;
  return PULL_REQUEST_STATE_PRESENTATION.open;
}

export interface MultiColumnAddMenuProps {
  readonly threadRef: ScopedThreadRef;
  readonly deck: MultiColumnDeck;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly keybindings?: ResolvedKeybindingsConfig | undefined;
  readonly getShortcutContext?: (() => ShortcutMatchContext) | undefined;
  readonly appTarget?: AppPanelTarget | undefined;
  readonly browserAvailable: boolean;
  readonly terminalAvailable: boolean;
  readonly diffAvailable: boolean;
  readonly filesAvailable: boolean;
  readonly pullRequestAvailable: boolean;
  readonly pullRequestsAvailable: boolean;
  readonly deviceAvailable: boolean;
  readonly subagentsAvailable: boolean;
  readonly sideChatAvailable: boolean;
  readonly sideChatDisabledReason?: string | null | undefined;
  readonly onAddBrowser: () => void;
  readonly onAddBrowserInProfile: (profileId: string) => void;
  readonly onAddTerminal: () => void;
  readonly onAddDiff: () => void;
  readonly onAddFiles: () => void;
  readonly onAddPullRequest: () => void;
  readonly onAddPullRequests: () => void;
  readonly onAddDevice: () => void;
  readonly onAddSubagents?: (() => void) | undefined;
  readonly onAddSideChat?: (() => void) | undefined;
  readonly onBeforeAdd?: (() => void) | undefined;
  readonly onRestoreCard: (card: MultiColumnCard) => void;
  readonly onFocusCard: (card: MultiColumnCard) => void;
  readonly groupContext?: MultiColumnGroupContext | undefined;
  /** Disables card-deck quotas when hosted in the narrow-screen sheet drawer. */
  readonly enforceQuotas?: boolean | undefined;
  /** Compact icon trigger for the narrow-screen sheet tab bar. */
  readonly compactTrigger?: boolean | undefined;
}

function SingletonStatusBadge({ status }: { readonly status: MultiColumnSingletonStatus }) {
  if (status.state === "none") return null;
  return (
    <span className="ml-auto pl-3 text-2xs text-muted-foreground">
      {status.state === "minimized" ? <T>Minimized</T> : <T>Open</T>}
    </span>
  );
}

function QuotaBadge({
  visibleCount,
  limit,
}: {
  readonly visibleCount: number;
  readonly limit: number | null;
}) {
  if (limit === null) return null;
  return (
    <span
      className={cn(
        "ml-auto pl-3 text-2xs tabular-nums",
        visibleCount >= limit ? "text-warning" : "text-muted-foreground",
      )}
    >
      {visibleCount}/{limit}
    </span>
  );
}

function DisabledTooltipMenuItem(props: {
  readonly disabled: boolean;
  readonly disabledReason?: string | undefined;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  const item = (
    <MenuItem
      disabled={props.disabled}
      className={props.disabled ? "data-disabled:pointer-events-auto" : undefined}
      onClick={props.onClick}
    >
      {props.children}
    </MenuItem>
  );
  if (!props.disabled || !props.disabledReason) return item;
  return <SharedTooltipTrigger render={item} label={props.disabledReason} disabled={false} />;
}

function CheckoutToolMenuItem(props: {
  readonly tool: MultiColumnGroupCheckoutTool;
  readonly icon: ReactNode;
  readonly label: ReactNode;
  readonly disabledReason: string;
  readonly action: MultiColumnGroupCheckoutAction;
  readonly singletonStatus: MultiColumnSingletonStatus;
  readonly onOpenDirect: () => void;
  readonly onSelectTarget: (ref: ScopedThreadRef) => void;
}) {
  if (props.action.mode === "submenu") {
    return (
      <MenuSub>
        <MenuSubTrigger data-multi-column-add-checkout-submenu={props.tool}>
          {props.icon}
          <span>{props.label}</span>
          <SingletonStatusBadge status={props.singletonStatus} />
        </MenuSubTrigger>
        <MenuSubPopup className="max-w-72">
          {props.action.targets.map((target) => (
            <MenuItem
              key={target.key}
              data-multi-column-add-checkout-target={target.key}
              onClick={() => props.onSelectTarget(target.threadRef)}
            >
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="min-w-0 truncate">{target.label}</span>
                {target.sublabel ? (
                  <span className="min-w-0 truncate text-2xs text-muted-foreground">
                    {target.sublabel}
                  </span>
                ) : null}
              </div>
            </MenuItem>
          ))}
        </MenuSubPopup>
      </MenuSub>
    );
  }

  return (
    <DisabledTooltipMenuItem
      disabled={!props.action.available}
      disabledReason={props.disabledReason}
      onClick={props.onOpenDirect}
    >
      {props.icon}
      <span>{props.label}</span>
      <SingletonStatusBadge status={props.singletonStatus} />
    </DisabledTooltipMenuItem>
  );
}

export function MultiColumnAddMenu(props: MultiColumnAddMenuProps) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const [open, setOpen] = useState(false);
  const [appSubmenuOpen, setAppSubmenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const appSubmenuTriggerRef = useRef<HTMLDivElement>(null);
  const browserDefaults = useBrowserDefaults();
  const addState = resolveAddMenuState(props.deck, { enforceQuotas: props.enforceQuotas });
  const turnItems = useTimelineVisibleTurnItems(props.threadRef);
  const canOpenArtifact = useEnvironmentScope(
    props.threadRef.environmentId,
    AuthPreviewOperateScope,
  );
  const openArtifact = useOpenArtifact(props.threadRef);
  const openGroupArtifact = useOpenGroupArtifact(props.threadRef);

  const groupEnvironmentIds = props.groupContext
    ? collectGroupEnvironmentIds(props.groupContext.members, props.threadRef.environmentId)
    : [];
  const operableGroupEnvironments = useEnvironmentsWithScope(
    groupEnvironmentIds.map((environmentId) => ({ environmentId })),
    AuthPreviewOperateScope,
  );
  const queryableGroupEnvironmentIds = groupEnvironmentIds.filter((environmentId) =>
    operableGroupEnvironments.has(environmentId),
  );
  const groupOpenArtifactResults = useAtomValue(
    listedGroupOpenArtifacts(environmentIdsKey(queryableGroupEnvironmentIds)),
  );
  const openArtifactsByEnvironment: OpenArtifactListByEnvironment[] =
    queryableGroupEnvironmentIds.map((environmentId, index) => ({
      environmentId,
      artifacts: AsyncResult.getOrElse(groupOpenArtifactResults[index]!, () => ({
        artifacts: EMPTY_OPEN_ARTIFACTS,
      })).artifacts,
    }));

  const threadArtifacts = canOpenArtifact ? deriveThreadArtifacts(turnItems, messages) : [];
  const artifactIdByItemId = new Map<string, string>();
  for (const { item } of turnItems) {
    if (item.type === "system_notice" && item.openArtifactId !== undefined) {
      artifactIdByItemId.set(item.id, item.openArtifactId);
    }
  }

  const groupArtifacts = props.groupContext
    ? deriveMultiColumnGroupArtifacts({
        activeThreadRef: props.threadRef,
        activeThreadArtifacts: threadArtifacts,
        openArtifactsByEnvironment,
        groupMembers: props.groupContext.members,
      })
    : {
        artifacts: threadArtifacts.map((artifact): MultiColumnGroupArtifactEntry => ({
          key: artifact.key,
          artifactId: artifact.artifactId,
          artifactType: artifact.artifactType,
          title: artifact.title,
          itemId: artifact.itemId,
          environmentId: props.threadRef.environmentId,
          sourceThreadId: props.threadRef.threadId,
          sourceThreadTitle: null,
        })),
        hasMultipleSources: false,
      };

  const groupPullRequests = props.groupContext
    ? deriveMultiColumnGroupPullRequests(props.groupContext.members)
    : null;
  const groupLinkedItems = props.groupContext
    ? aggregateGroupLinkedItems(props.groupContext.members)
    : null;
  const hasGroupLinkedItems =
    groupLinkedItems !== null &&
    (visibleThreadPullRequests(groupLinkedItems.rawPullRequests).length > 0 ||
      groupLinkedItems.issues.length > 0);

  const filesAction = resolveMultiColumnGroupCheckoutAction({
    tool: "files",
    checkoutTargets: props.groupContext?.checkoutTargets,
    fallbackAvailable: props.filesAvailable,
  });
  const diffAction = resolveMultiColumnGroupCheckoutAction({
    tool: "diff",
    checkoutTargets: props.groupContext?.checkoutTargets,
    fallbackAvailable: props.diffAvailable,
  });
  const terminalAction = resolveMultiColumnGroupCheckoutAction({
    tool: "terminal",
    checkoutTargets: props.groupContext?.checkoutTargets,
    fallbackAvailable: props.terminalAvailable,
  });

  useRightPanelNewShortcut({
    enabled: props.keybindings !== undefined && props.getShortcutContext !== undefined,
    menuOpen: open,
    setMenuOpen: setOpen,
    triggerRef,
    keybindings: props.keybindings,
    getShortcutContext: props.getShortcutContext,
    forceRightPanelOpenContext: false,
  });

  const browserProfileItems: PanelPickerItem[] = browserDefaults.profiles.map((profile) => ({
    key: profile.id,
    name: profile.name,
    onSelect: () => {
      props.onBeforeAdd?.();
      props.onAddBrowserInProfile(profile.id);
      setOpen(false);
    },
  }));

  const openOrActivateSingleton = (status: MultiColumnSingletonStatus, onAddNew: () => void) => {
    if (status.state === "minimized" && status.card) {
      props.onRestoreCard(status.card);
    } else if (status.state === "visible" && status.card) {
      props.onFocusCard(status.card);
    } else {
      props.onBeforeAdd?.();
      onAddNew();
    }
    setOpen(false);
  };

  const findExistingArtifactCard = (
    artifact: MultiColumnGroupArtifactEntry,
  ): MultiColumnCard | null => {
    for (const card of [...props.deck.openCards, ...props.deck.allMinimizedCards]) {
      if (card.surface.kind !== "preview" || !card.surface.resourceId) continue;
      const previewEnvId =
        card.surface.targetThreadRef?.environmentId ?? props.threadRef.environmentId;
      if (previewEnvId !== artifact.environmentId) continue;
      const snapshot = props.previewSessions[card.surface.resourceId];
      const sessionItemId = snapshot?.artifactItemId;
      if (!sessionItemId) continue;
      if (
        (artifact.itemId !== undefined && sessionItemId === artifact.itemId) ||
        artifactIdByItemId.get(sessionItemId) === artifact.artifactId ||
        sessionItemId === groupArtifactCardItemId(artifact.artifactId) ||
        sessionItemId === `space-artifact-${artifact.artifactId}` ||
        extractPreviewUrlArtifactId(snapshot) === artifact.artifactId
      ) {
        return card;
      }
    }
    return null;
  };

  const canOpenArtifactInGroupCard = (artifact: MultiColumnGroupArtifactEntry) =>
    artifact.itemId !== undefined ||
    (artifact.environmentId === props.threadRef.environmentId && artifact.sourceThreadId !== null);

  const openAggregatedArtifact = (artifact: MultiColumnGroupArtifactEntry) => {
    props.onBeforeAdd?.();
    if (artifact.itemId !== undefined) {
      void openArtifact(artifact.itemId);
      return;
    }
    if (
      artifact.environmentId === props.threadRef.environmentId &&
      artifact.sourceThreadId !== null
    ) {
      void openGroupArtifact(
        scopeThreadRef(artifact.environmentId, artifact.sourceThreadId),
        artifact.artifactId,
      );
      return;
    }
    if (artifact.summary) {
      rememberOpenArtifactSummary(artifact.environmentId, artifact.summary);
    }
    void navigate({
      to: "/apps/space/artifact/$artifactId",
      params: { artifactId: artifact.artifactId },
      search:
        artifact.environmentId === primaryEnvironmentId
          ? {}
          : { environmentId: artifact.environmentId },
    });
  };

  const openGroupPullRequest = (entry: MultiColumnGroupPullRequestEntry) => {
    props.onBeforeAdd?.();
    useRightPanelStore.getState().openPullRequest(props.threadRef, {
      ...(entry.environmentId === props.threadRef.environmentId
        ? {}
        : { environmentId: entry.environmentId }),
      projectId: entry.projectId,
      ...(entry.host ? { host: entry.host } : {}),
      repository: entry.repository,
      number: entry.number,
      url: entry.url,
    });
    setOpen(false);
  };

  const showSideChat =
    props.onAddSideChat !== undefined && isVisiblePanelLauncherAction("side-chat");
  const sideChatEnabled = props.sideChatAvailable && !props.sideChatDisabledReason;
  const browserEnabled = props.browserAvailable && addState.browser.canAddNew;
  const browserDisabledReason = !props.browserAvailable
    ? gt`Browser previews are only available in the Bottega desktop app.`
    : !addState.browser.canAddNew
      ? gt`Maximum open browser cards reached. Minimize or close one first.`
      : undefined;
  const deviceEnabled = props.deviceAvailable && addState.device.canAddNew;
  const deviceDisabledReason = !props.deviceAvailable
    ? gt`Devices are only available from a thread.`
    : !addState.device.canAddNew
      ? gt`Maximum open device cards reached. Minimize or close one first.`
      : undefined;
  const showApps = props.appTarget !== undefined && isVisiblePanelLauncherAction("app");

  return (
    <Menu
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setAppSubmenuOpen(false);
      }}
    >
      <MenuTrigger
        render={
          <Button
            ref={triggerRef}
            variant={props.compactTrigger ? "ghost-muted" : "default"}
            size={props.compactTrigger ? "icon-xs" : "sm-pill"}
            className="[-webkit-app-region:no-drag]"
            data-multi-column-add-button=""
            aria-label={gt`Add card`}
          />
        }
      >
        <PlusIcon className="size-3.5" />
        {props.compactTrigger ? null : (
          <span>
            <T>Add</T>
          </span>
        )}
      </MenuTrigger>
      <MenuPopup align="end" side="bottom" sideOffset={6} className="min-w-52">
        {showSideChat ? (
          <DisabledTooltipMenuItem
            disabled={!sideChatEnabled}
            disabledReason={
              props.sideChatDisabledReason ?? gt`Side chats start after the first message.`
            }
            onClick={() => {
              props.onBeforeAdd?.();
              props.onAddSideChat?.();
              setOpen(false);
            }}
          >
            <MessagesSquare />
            <span>
              <T>Side chat</T>
            </span>
          </DisabledTooltipMenuItem>
        ) : null}

        {groupArtifacts.artifacts.length > 0 ? (
          <MenuSub>
            <MenuSubTrigger>
              <BoxesIcon />
              <span>
                <T>Artifacts</T>
              </span>
              <QuotaBadge
                visibleCount={addState.artifact.visibleCount}
                limit={addState.artifact.limit}
              />
            </MenuSubTrigger>
            <MenuSubPopup className="max-w-72">
              {groupArtifacts.artifacts.map((artifact) => {
                const Icon = artifact.artifactType
                  ? artifactTypeIcons[artifact.artifactType]
                  : BoxesIcon;
                const groupEntry =
                  props.groupContext?.groupArtifacts?.getEntryState(
                    artifact.environmentId,
                    artifact.artifactId,
                  ) ?? null;
                const existingCard = groupEntry ? null : findExistingArtifactCard(artifact);
                const isAlreadyOpen = groupEntry
                  ? groupEntry.visible
                  : existingCard !== null && props.deck.openCards.includes(existingCard);
                const isMinimized = groupEntry
                  ? groupEntry.minimized
                  : existingCard !== null && props.deck.allMinimizedCards.includes(existingCard);
                const opensAsCard =
                  canOpenArtifactInGroupCard(artifact) ||
                  existingCard !== null ||
                  groupEntry !== null;
                const canRevealExisting = groupEntry
                  ? groupEntry.canReveal
                  : addState.artifact.canAddNew;
                const blockedByLimit =
                  opensAsCard &&
                  !isAlreadyOpen &&
                  (groupEntry !== null || isMinimized
                    ? !canRevealExisting
                    : !addState.artifact.canAddNew);
                const showSourceSubtitle =
                  groupArtifacts.hasMultipleSources && artifact.sourceThreadTitle !== null;

                return (
                  <DisabledTooltipMenuItem
                    key={artifact.key}
                    disabled={blockedByLimit}
                    disabledReason={
                      blockedByLimit
                        ? gt`Maximum open artifact cards reached. Minimize or close one first.`
                        : undefined
                    }
                    onClick={() => {
                      if (groupEntry) {
                        if (groupEntry.visible) {
                          groupEntry.onFocus();
                        } else {
                          groupEntry.onRestore();
                        }
                      } else if (isMinimized && existingCard) {
                        props.onRestoreCard(existingCard);
                      } else if (isAlreadyOpen && existingCard) {
                        props.onFocusCard(existingCard);
                      } else {
                        openAggregatedArtifact(artifact);
                      }
                      setOpen(false);
                    }}
                  >
                    <Icon />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="min-w-0 truncate">{artifact.title}</span>
                      {showSourceSubtitle ? (
                        <span
                          data-multi-column-artifact-source=""
                          className="min-w-0 truncate text-2xs text-muted-foreground"
                        >
                          {artifact.sourceThreadTitle}
                        </span>
                      ) : null}
                    </div>
                    {isMinimized ? (
                      <span className="ml-auto pl-2 text-2xs text-muted-foreground">
                        <T>Minimized</T>
                      </span>
                    ) : isAlreadyOpen ? (
                      <span className="ml-auto pl-2 text-2xs text-muted-foreground">
                        <T>Open</T>
                      </span>
                    ) : null}
                  </DisabledTooltipMenuItem>
                );
              })}
            </MenuSubPopup>
          </MenuSub>
        ) : null}

        {isVisiblePanelLauncherAction("preview") ? (
          browserEnabled && browserProfileItems.length > 1 ? (
            <MenuSub>
              <MenuSubTrigger
                onClick={(event) => {
                  const pointerType =
                    "pointerType" in event.nativeEvent &&
                    typeof event.nativeEvent.pointerType === "string"
                      ? event.nativeEvent.pointerType
                      : undefined;
                  if (pointerType === "touch") return;
                  props.onBeforeAdd?.();
                  props.onAddBrowser();
                  setOpen(false);
                }}
              >
                <Globe2 />
                <span>
                  <T>Browser</T>
                </span>
                <QuotaBadge
                  visibleCount={addState.browser.visibleCount}
                  limit={addState.browser.limit}
                />
              </MenuSubTrigger>
              <PanelPickerPopup submenu items={browserProfileItems} />
            </MenuSub>
          ) : (
            <DisabledTooltipMenuItem
              disabled={!browserEnabled}
              disabledReason={browserDisabledReason}
              onClick={() => {
                props.onBeforeAdd?.();
                props.onAddBrowser();
                setOpen(false);
              }}
            >
              <Globe2 />
              <span>
                <T>Browser</T>
              </span>
              <QuotaBadge
                visibleCount={addState.browser.visibleCount}
                limit={addState.browser.limit}
              />
            </DisabledTooltipMenuItem>
          )
        ) : null}

        {showApps && props.appTarget ? (
          addState.app.canAddNew ? (
            <AppPanelMenu
              target={props.appTarget}
              open={appSubmenuOpen}
              onOpenChange={setAppSubmenuOpen}
              triggerRef={appSubmenuTriggerRef}
              onSelect={() => {
                props.onBeforeAdd?.();
                setAppSubmenuOpen(false);
                setOpen(false);
              }}
            />
          ) : (
            <DisabledTooltipMenuItem
              disabled
              disabledReason={gt`Maximum open app cards reached. Minimize or close one first.`}
              onClick={() => {}}
            >
              <BoxesIcon />
              <span>
                <T>Apps</T>
              </span>
              <QuotaBadge visibleCount={addState.app.visibleCount} limit={addState.app.limit} />
            </DisabledTooltipMenuItem>
          )
        ) : null}

        <MenuSeparator />

        {isVisiblePanelLauncherAction("files") ? (
          <CheckoutToolMenuItem
            tool="files"
            icon={<Files />}
            label={<T>Files</T>}
            disabledReason={gt`Files are only available when a project is open.`}
            action={filesAction}
            singletonStatus={addState.files}
            onOpenDirect={() =>
              openOrActivateSingleton(
                addState.files,
                filesAction.mode === "direct" && filesAction.target && props.groupContext
                  ? () => props.groupContext!.onAddFilesForThread(filesAction.target!.threadRef)
                  : props.onAddFiles,
              )
            }
            onSelectTarget={(ref) => {
              props.onBeforeAdd?.();
              props.groupContext?.onAddFilesForThread(ref);
              setOpen(false);
            }}
          />
        ) : null}

        {isVisiblePanelLauncherAction("diff") ? (
          <CheckoutToolMenuItem
            tool="diff"
            icon={<FileDiff />}
            label={<T>Diff</T>}
            disabledReason={gt`Diff is only available for server threads in Git repositories.`}
            action={diffAction}
            singletonStatus={addState.diff}
            onOpenDirect={() =>
              openOrActivateSingleton(
                addState.diff,
                diffAction.mode === "direct" && diffAction.target && props.groupContext
                  ? () => props.groupContext!.onAddDiffForThread(diffAction.target!.threadRef)
                  : props.onAddDiff,
              )
            }
            onSelectTarget={(ref) => {
              props.onBeforeAdd?.();
              props.groupContext?.onAddDiffForThread(ref);
              setOpen(false);
            }}
          />
        ) : null}

        {isVisiblePanelLauncherAction("terminal") ? (
          <CheckoutToolMenuItem
            tool="terminal"
            icon={<TerminalSquare />}
            label={<T>Terminal</T>}
            disabledReason={gt`Terminal surfaces are only available from a project thread.`}
            action={terminalAction}
            singletonStatus={addState.terminal}
            onOpenDirect={() =>
              openOrActivateSingleton(
                addState.terminal,
                terminalAction.mode === "direct" && terminalAction.target && props.groupContext
                  ? () =>
                      props.groupContext!.onAddTerminalForThread(terminalAction.target!.threadRef)
                  : props.onAddTerminal,
              )
            }
            onSelectTarget={(ref) => {
              props.onBeforeAdd?.();
              props.groupContext?.onAddTerminalForThread(ref);
              setOpen(false);
            }}
          />
        ) : null}

        {isVisiblePanelLauncherAction("device") ? (
          <DisabledTooltipMenuItem
            disabled={!deviceEnabled}
            disabledReason={deviceDisabledReason}
            onClick={() => {
              props.onBeforeAdd?.();
              props.onAddDevice();
              setOpen(false);
            }}
          >
            <Smartphone />
            <span>
              <T>Device</T>
            </span>
            <QuotaBadge visibleCount={addState.device.visibleCount} limit={addState.device.limit} />
          </DisabledTooltipMenuItem>
        ) : null}

        {props.onAddSubagents && isVisiblePanelLauncherAction("subagents") ? (
          <DisabledTooltipMenuItem
            disabled={!props.subagentsAvailable}
            disabledReason={gt`This thread has no subagents yet.`}
            onClick={() => openOrActivateSingleton(addState.subagents, props.onAddSubagents!)}
          >
            <Bot />
            <span>
              <T>Subagents</T>
            </span>
            <SingletonStatusBadge status={addState.subagents} />
          </DisabledTooltipMenuItem>
        ) : null}

        {isVisiblePanelLauncherAction("pull-request") &&
        groupPullRequests &&
        groupPullRequests.pullRequests.length >= 2 ? (
          <MenuSub>
            <MenuSubTrigger data-multi-column-add-group-prs="">
              <PullRequestGlyph.pullRequest />
              <span>
                <T>Pull requests</T>
              </span>
              <span className="ml-auto pl-3 text-2xs tabular-nums text-muted-foreground">
                {groupPullRequests.pullRequests.length}
              </span>
            </MenuSubTrigger>
            <MenuSubPopup className="max-w-72">
              {groupPullRequests.pullRequests.map((entry) => {
                const presentation = pullRequestEntryPresentation(entry);
                const PrIcon = presentation.Icon;
                const primaryLabel = entry.title
                  ? `#${entry.number} ${entry.title}`
                  : `#${entry.number}`;
                const showSourceSubtitle =
                  groupPullRequests.hasMultipleSources && entry.sourceThreadTitle !== null;
                return (
                  <MenuItem key={entry.key} onClick={() => openGroupPullRequest(entry)}>
                    <PrIcon className={presentation.toneClassName} />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="min-w-0 truncate">{primaryLabel}</span>
                      {showSourceSubtitle ? (
                        <span
                          data-multi-column-pr-source=""
                          className="min-w-0 truncate text-2xs text-muted-foreground"
                        >
                          {entry.sourceThreadTitle}
                        </span>
                      ) : null}
                    </div>
                  </MenuItem>
                );
              })}
            </MenuSubPopup>
          </MenuSub>
        ) : isVisiblePanelLauncherAction("pull-request") &&
          groupPullRequests &&
          groupPullRequests.pullRequests.length === 1 ? (
          <MenuItem onClick={() => openGroupPullRequest(groupPullRequests.pullRequests[0]!)}>
            <PullRequestGlyph.pullRequest />
            <span>
              <T>Pull request</T>
            </span>
            <MenuItemDetail>#{groupPullRequests.pullRequests[0]!.number}</MenuItemDetail>
          </MenuItem>
        ) : isVisiblePanelLauncherAction("pull-request") && props.pullRequestAvailable ? (
          <MenuItem
            onClick={() => {
              props.onBeforeAdd?.();
              props.onAddPullRequest();
              setOpen(false);
            }}
          >
            <PullRequestGlyph.pullRequest />
            <span>
              <T>Pull request</T>
            </span>
          </MenuItem>
        ) : null}

        {isVisiblePanelLauncherAction("pull-requests") &&
        (props.pullRequestsAvailable || hasGroupLinkedItems) ? (
          <MenuItem
            onClick={() => {
              if (addState.pullRequests.state === "minimized" && addState.pullRequests.card) {
                props.onRestoreCard(addState.pullRequests.card);
                useRightPanelStore.getState().activateSurface(props.threadRef, "pull-requests");
              } else if (
                addState.pullRequests.state === "visible" &&
                addState.pullRequests.card &&
                addState.pullRequests.card.surface.kind === "pull-requests"
              ) {
                props.onFocusCard(addState.pullRequests.card);
              } else if (props.pullRequestsAvailable) {
                props.onBeforeAdd?.();
                props.onAddPullRequests();
              } else {
                props.onBeforeAdd?.();
                useRightPanelStore.getState().open(props.threadRef, "pull-requests");
              }
              setOpen(false);
            }}
          >
            <PullRequestGlyph.link />
            <span>
              <T>Linked items</T>
            </span>
            <SingletonStatusBadge status={addState.pullRequests} />
          </MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
