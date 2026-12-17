/**
 * [INPUT]: Multi-column deck quotas, availability flags, browser profiles, thread artifacts, and surface open/restore callbacks.
 * [OUTPUT]: MultiColumnAddMenu rendering the + Add pill button and its quota-aware dropdown menu.
 * [POS]: Replaces the third-column toggle button when Labs Workspace layout is set to Multi-column.
 * [PROTOCOL]: Update this header when making changes.
 */

import { deriveThreadArtifacts } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import {
  AuthPreviewOperateScope,
  type PreviewSessionSnapshot,
  type ResolvedKeybindingsConfig,
  type ScopedThreadRef,
} from "@t3tools/contracts";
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
import { useRef, useState } from "react";

import { AppPanelMenu, type AppPanelTarget } from "~/bottega/apps/appNavigation";
import { artifactTypeIcons } from "~/bottega/artifacts/artifactTypeIcons";
import { useOpenArtifact } from "~/bottega/artifacts/openArtifactPreview";
import { isVisiblePanelLauncherAction } from "~/bottega/featureVisibility";
import { useBrowserDefaults } from "~/browser/browserDefaults";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuItem,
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
import { useTimelineVisibleTurnItems } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";

import {
  resolveAddMenuState,
  type MultiColumnCard,
  type MultiColumnDeck,
  type MultiColumnSingletonStatus,
} from "./multiColumnDeck.logic";
import { PanelPickerPopup, type PanelPickerItem } from "./PanelPicker";
import { useRightPanelNewShortcut } from "./useRightPanelNewShortcut";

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
  readonly onRestoreCard: (card: MultiColumnCard) => void;
  readonly onFocusCard: (card: MultiColumnCard) => void;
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
  readonly children: React.ReactNode;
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

export function MultiColumnAddMenu(props: MultiColumnAddMenuProps) {
  const gt = useGT();
  const messages = useMessages();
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

  const threadArtifacts = canOpenArtifact ? deriveThreadArtifacts(turnItems, messages) : [];
  const artifactIdByItemId = new Map<string, string>();
  for (const { item } of turnItems) {
    if (item.type === "system_notice" && item.openArtifactId !== undefined) {
      artifactIdByItemId.set(item.id, item.openArtifactId);
    }
  }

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
      onAddNew();
    }
    setOpen(false);
  };

  const findExistingArtifactCard = (itemId: string, artifactId: string): MultiColumnCard | null => {
    for (const card of [...props.deck.openCards, ...props.deck.allMinimizedCards]) {
      if (card.surface.kind !== "preview" || !card.surface.resourceId) continue;
      const sessionItemId = props.previewSessions[card.surface.resourceId]?.artifactItemId;
      if (!sessionItemId) continue;
      if (sessionItemId === itemId || artifactIdByItemId.get(sessionItemId) === artifactId) {
        return card;
      }
    }
    return null;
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
              props.onAddSideChat?.();
              setOpen(false);
            }}
          >
            <MessagesSquare />
            <span>
              <T>Chat</T>
            </span>
          </DisabledTooltipMenuItem>
        ) : null}

        {threadArtifacts.length > 0 ? (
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
            <MenuSubPopup className="max-w-60">
              {threadArtifacts.map((artifact) => {
                const Icon = artifact.artifactType
                  ? artifactTypeIcons[artifact.artifactType]
                  : BoxesIcon;
                const existingCard = findExistingArtifactCard(artifact.itemId, artifact.artifactId);
                const isAlreadyOpen =
                  existingCard !== null && props.deck.openCards.includes(existingCard);
                const isMinimized =
                  existingCard !== null && props.deck.allMinimizedCards.includes(existingCard);
                const blockedByLimit = !isAlreadyOpen && !addState.artifact.canAddNew;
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
                      if (isMinimized && existingCard) {
                        props.onRestoreCard(existingCard);
                      } else if (isAlreadyOpen && existingCard) {
                        props.onFocusCard(existingCard);
                      } else {
                        void openArtifact(artifact.itemId);
                      }
                      setOpen(false);
                    }}
                  >
                    <Icon />
                    <span className="min-w-0 truncate">{artifact.title}</span>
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
          <DisabledTooltipMenuItem
            disabled={!props.filesAvailable}
            disabledReason={gt`Files are only available when a project is open.`}
            onClick={() => openOrActivateSingleton(addState.files, props.onAddFiles)}
          >
            <Files />
            <span>
              <T>Files</T>
            </span>
            <SingletonStatusBadge status={addState.files} />
          </DisabledTooltipMenuItem>
        ) : null}

        {isVisiblePanelLauncherAction("diff") ? (
          <DisabledTooltipMenuItem
            disabled={!props.diffAvailable}
            disabledReason={gt`Diff is only available for server threads in Git repositories.`}
            onClick={() => openOrActivateSingleton(addState.diff, props.onAddDiff)}
          >
            <FileDiff />
            <span>
              <T>Diff</T>
            </span>
            <SingletonStatusBadge status={addState.diff} />
          </DisabledTooltipMenuItem>
        ) : null}

        {isVisiblePanelLauncherAction("terminal") ? (
          <DisabledTooltipMenuItem
            disabled={!props.terminalAvailable}
            disabledReason={gt`Terminal surfaces are only available from a project thread.`}
            onClick={() => openOrActivateSingleton(addState.terminal, props.onAddTerminal)}
          >
            <TerminalSquare />
            <span>
              <T>Terminal</T>
            </span>
            <SingletonStatusBadge status={addState.terminal} />
          </DisabledTooltipMenuItem>
        ) : null}

        {isVisiblePanelLauncherAction("device") ? (
          <DisabledTooltipMenuItem
            disabled={!deviceEnabled}
            disabledReason={deviceDisabledReason}
            onClick={() => {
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

        {isVisiblePanelLauncherAction("pull-request") && props.pullRequestAvailable ? (
          <MenuItem
            onClick={() => {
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

        {isVisiblePanelLauncherAction("pull-requests") && props.pullRequestsAvailable ? (
          <MenuItem
            onClick={() => openOrActivateSingleton(addState.pullRequests, props.onAddPullRequests)}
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
