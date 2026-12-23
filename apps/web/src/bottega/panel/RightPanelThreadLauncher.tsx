/**
 * [INPUT]: Current thread AppPanelTarget, thread turn items, subagents overview, side chats, active devices, and panel callbacks.
 * [OUTPUT]: Expanded thread-associated resource cards (Artifacts with visual preview, Base tables, Subagents, Side chats, Devices) for the right panel empty launcher.
 * [POS]: Bottega's context-aware top section inside RightPanelEmptyState, adapting between 2 columns (wide) and 1 column (narrow).
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  DEFAULT_MAX_LAUNCHER_SIDE_CHATS,
  deriveThreadArtifacts,
  deriveThreadBaseTables,
  deriveThreadDeviceResources,
  deriveThreadSideChats,
  indexKnownBaseTables,
  selectLauncherSubagentRows,
  type ThreadArtifactResource,
  type ThreadBaseTableResource,
  type ThreadDeviceResource,
  type ThreadSideChatResource,
} from "@t3tools/client-runtime/bottega/thread-panel-resources";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  arrayElementsEqual,
  parseThreadKey,
  threadKey,
} from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import { promptTitle } from "@t3tools/client-runtime/state/subagentRuntime";
import {
  deriveThreadSubagentsOverview,
  type ThreadSubagentOverviewRow,
} from "@t3tools/client-runtime/state/thread-subagents";
import { subagentRequest } from "@t3tools/client-runtime/state/threads";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, type OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2Subagent } from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import { useNavigate } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import { T, useGT, useMessages, Var } from "gt-react";
import { BotIcon, BoxesIcon, ChevronRight, MessagesSquareIcon, Table2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { isVisiblePanelLauncherAction } from "~/bottega/featureVisibility";
import { AndroidIcon, AppleIcon } from "~/components/Icons";
import { threadRelationshipStatusLabel } from "~/components/chat/ThreadRelationshipIcon";
import { EnvironmentSubagentAvatar } from "~/components/chat/V2LifecycleRow";
import { useArchivedThreadSnapshots } from "~/lib/archivedThreadsState";
import { openSideThread } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { useDeviceState } from "~/state/device";
import {
  useDescendantSubagentShells,
  useHiddenThreadKeys,
  useQuietThreadProjection,
  useReopenedRemoteTasks,
  useTimelineVisibleTurnItems,
} from "~/state/entities";
import { useEnvironmentProviders } from "~/state/environments";
import { useLinkedThreadOpener } from "~/state/linkedThreadView";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { environmentThreadShells } from "~/state/threads";
import { buildThreadRouteParams } from "~/threadRoutes";

import type { AppPanelTarget } from "../apps/appNavigation";
import { appList } from "../apps/appRpc";
import { artifactTypeIcons } from "../artifacts/artifactTypeIcons";
import { useOpenArtifact } from "../artifacts/openArtifactPreview";

export interface ThreadLauncherResourcesData {
  readonly artifacts: ReadonlyArray<ThreadArtifactResource>;
  readonly baseTables: ReadonlyArray<ThreadBaseTableResource>;
  readonly subagentRows: ReadonlyArray<ThreadSubagentOverviewRow>;
  readonly subagentsTotalCount: number;
  readonly sideChats: ReadonlyArray<ThreadSideChatResource>;
  readonly devices: ReadonlyArray<ThreadDeviceResource>;
  readonly providers: ReadonlyArray<ServerProvider> | undefined;
  readonly providersByEnvironment: ReadonlyMap<string, ReadonlyArray<ServerProvider>>;
  readonly hasAny: boolean;
}

const EMPTY_LAUNCHER_DATA: ThreadLauncherResourcesData = {
  artifacts: [],
  baseTables: [],
  subagentRows: [],
  subagentsTotalCount: 0,
  sideChats: [],
  devices: [],
  providers: undefined,
  providersByEnvironment: new Map(),
  hasAny: false,
};

const EMPTY_SIDE_CHAT_SHELLS: ReadonlyArray<EnvironmentThreadShell> = [];
const EMPTY_SIDE_CHAT_SHELLS_ATOM = Atom.make(EMPTY_SIDE_CHAT_SHELLS);

const quietSideChatShellsAtomFamily = Atom.family((key: string) => {
  const ref = parseThreadKey(key);
  let previous: ReadonlyArray<EnvironmentThreadShell> = EMPTY_SIDE_CHAT_SHELLS;
  return Atom.make((get) => {
    const sideChats = get(environmentThreadShells.sideChatsAtom(ref));
    if (sideChats.length === 0) {
      previous = EMPTY_SIDE_CHAT_SHELLS;
      return previous;
    }
    const next: EnvironmentThreadShell[] = [];
    for (const sideChat of sideChats) {
      const quiet = get(
        environmentThreadShells.quietThreadShellAtom({
          environmentId: ref.environmentId,
          threadId: sideChat.id,
        }),
      );
      if (quiet !== null) next.push(quiet);
    }
    if (arrayElementsEqual(previous, next)) return previous;
    previous = next;
    return next;
  }).pipe(Atom.withLabel(`bottega-quiet-side-chat-shells:${key}`));
});

function useQuietSideChatShells(
  ref: ScopedThreadRef | null,
): ReadonlyArray<EnvironmentThreadShell> {
  return useAtomValue(
    ref === null ? EMPTY_SIDE_CHAT_SHELLS_ATOM : quietSideChatShellsAtomFamily(threadKey(ref)),
  );
}

function nonEmptyTitle(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function useThreadLauncherResources(
  target: AppPanelTarget | undefined,
): ThreadLauncherResourcesData {
  const messages = useMessages();
  const threadRef = target?.threadRef ?? null;
  const baseCatalogQuery = useEnvironmentQuery(
    target
      ? appList({
          environmentId: target.threadRef.environmentId,
          input: { projectId: target.projectId, baseCatalog: true },
        })
      : null,
  );
  const turnItems = useTimelineVisibleTurnItems(threadRef);
  const canOpenArtifacts = useEnvironmentScope(
    threadRef?.environmentId ?? null,
    AuthPreviewOperateScope,
  );
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const descendantShells = useDescendantSubagentShells(threadRef);
  const liveSideChatShells = useQuietSideChatShells(threadRef);
  const archived = useArchivedThreadSnapshots(threadRef !== null ? [threadRef.environmentId] : []);
  const hiddenKeys = useHiddenThreadKeys();
  const reopenedRemoteTasks = useReopenedRemoteTasks(threadRef);
  const providersByEnvironment = useEnvironmentProviders();
  const { state: deviceState } = useDeviceState(threadRef?.environmentId ?? null);

  if (!target) return EMPTY_LAUNCHER_DATA;

  const { environmentId, threadId } = target.threadRef;
  const artifacts = canOpenArtifacts ? deriveThreadArtifacts(turnItems, messages) : [];
  const baseTables =
    baseCatalogQuery.data === null
      ? []
      : deriveThreadBaseTables(turnItems, {
          projectId: target.projectId,
          knownTablesByProject: indexKnownBaseTables(baseCatalogQuery.data, target.projectId),
        });
  const overview = deriveThreadSubagentsOverview({
    currentThreadId: threadId,
    projection,
    shells: descendantShells,
    reopenedRemoteTaskIds: reopenedRemoteTasks,
    isThreadHidden: (targetId) => hiddenKeys.has(threadKey({ environmentId, threadId: targetId })),
    resolve: messages,
  });
  const subagentRows = selectLauncherSubagentRows(overview.rows);
  const archivedShells = archived.snapshots.find((entry) => entry.environmentId === environmentId)
    ?.snapshot.threads;
  const sideChats = isVisiblePanelLauncherAction("side-chat")
    ? deriveThreadSideChats({
        currentThreadId: threadId,
        liveShells: liveSideChatShells,
        archivedShells,
        isThreadHidden: (targetId) =>
          hiddenKeys.has(threadKey({ environmentId, threadId: targetId })),
      })
    : [];
  const devices = deriveThreadDeviceResources(deviceState, threadId);

  return {
    artifacts,
    baseTables,
    subagentRows,
    subagentsTotalCount: overview.totalCount,
    sideChats,
    devices,
    providers: providersByEnvironment.get(environmentId),
    providersByEnvironment,
    hasAny:
      artifacts.length > 0 ||
      baseTables.length > 0 ||
      subagentRows.length > 0 ||
      sideChats.length > 0 ||
      devices.length > 0,
  };
}

function ArtifactThumbnailStage({
  type,
  title,
}: {
  readonly type: OpenArtifactTypeId | undefined;
  readonly title: string;
}) {
  switch (type) {
    case "design":
      return (
        <div
          aria-hidden
          className="flex h-[68px] w-full items-center justify-center gap-1.5 border-b border-border/50 bg-muted/40 px-3 py-2"
        >
          <div className="flex h-[46px] w-[42px] flex-col gap-1 rounded-sm border border-border/80 bg-background p-1">
            <span className="h-1 w-full rounded-xs bg-foreground/10" />
            <div className="grid flex-1 grid-cols-2 gap-0.5">
              <span className="rounded-xs bg-foreground/12" />
              <span className="rounded-xs bg-foreground/12" />
            </div>
          </div>
          <div className="flex h-[46px] w-[42px] flex-col gap-1 rounded-sm border border-border/80 bg-background p-1">
            <span className="h-1 w-2/3 rounded-xs bg-foreground/18" />
            <span className="h-1 w-full rounded-xs bg-foreground/8" />
            <span className="h-1 w-4/5 rounded-xs bg-foreground/8" />
          </div>
          <div className="flex h-[46px] w-[42px] gap-0.5 rounded-sm border border-border/80 bg-background p-1">
            <span className="flex-1 rounded-xs bg-foreground/8" />
            <span className="w-2 rounded-xs bg-foreground/16" />
          </div>
        </div>
      );
    case "docs":
      return (
        <div
          aria-hidden
          className="flex h-[68px] w-full items-center justify-center border-b border-border/50 bg-muted/40 px-3 py-2"
        >
          <div className="flex h-[48px] w-full flex-col gap-1 overflow-hidden rounded-md border border-border/80 bg-background px-2 py-1.5">
            <span className="truncate text-3xs font-semibold leading-tight text-foreground/90">
              {title}
            </span>
            <span className="h-1 w-full rounded-full bg-foreground/10" />
            <span className="h-1 w-4/5 rounded-full bg-foreground/8" />
          </div>
        </div>
      );
    case "slides":
      return (
        <div
          aria-hidden
          className="flex h-[68px] w-full items-center justify-center border-b border-border/50 bg-muted/40 px-3 py-2"
        >
          <div className="flex h-[48px] w-[86px] flex-col justify-between rounded-md border border-border/80 bg-background p-2">
            <span className="h-1.5 w-3/5 rounded-full bg-foreground/22" />
            <div className="flex gap-1">
              <span className="h-4 flex-1 rounded-xs bg-foreground/8" />
              <span className="h-4 w-5 rounded-xs bg-foreground/14" />
            </div>
          </div>
        </div>
      );
    case "sheets":
      return (
        <div
          aria-hidden
          className="flex h-[68px] w-full items-center justify-center border-b border-border/50 bg-muted/40 px-3 py-2"
        >
          <div className="grid h-[48px] w-full grid-cols-3 grid-rows-3 overflow-hidden rounded-md border border-border/80 bg-background">
            <span className="border-r border-b border-border/60 bg-muted/70" />
            <span className="border-r border-b border-border/60 bg-muted/70" />
            <span className="border-b border-border/60 bg-muted/70" />
            <span className="border-r border-b border-border/50" />
            <span className="border-r border-b border-border/50" />
            <span className="border-b border-border/50" />
            <span className="border-r border-border/50" />
            <span className="border-r border-border/50" />
            <span />
          </div>
        </div>
      );
    case "data":
      return (
        <div
          aria-hidden
          className="flex h-[68px] w-full items-center justify-center border-b border-border/50 bg-muted/40 px-3 py-2"
        >
          <div className="flex h-[48px] w-full items-end justify-center gap-1.5 rounded-md border border-border/80 bg-background px-3 py-2">
            <span className="h-3 w-2.5 rounded-t-xs bg-foreground/12" />
            <span className="h-5 w-2.5 rounded-t-xs bg-foreground/18" />
            <span className="h-4 w-2.5 rounded-t-xs bg-foreground/14" />
            <span className="h-7 w-2.5 rounded-t-xs bg-foreground/26" />
            <span className="h-6 w-2.5 rounded-t-xs bg-foreground/20" />
          </div>
        </div>
      );
    case "whiteboard":
      return (
        <div
          aria-hidden
          className="flex h-[68px] w-full items-center justify-center border-b border-border/50 bg-muted/40 px-3 py-2"
        >
          <div className="relative h-[48px] w-full rounded-md border border-border/80 bg-background">
            <span className="absolute top-2 left-3 h-4 w-7 rounded-xs border border-border/80 bg-muted/60" />
            <span className="absolute top-3.5 left-10 h-px w-4 bg-border" />
            <span className="absolute right-3 bottom-2 h-4 w-8 rounded-xs border border-border/80 bg-muted/80" />
          </div>
        </div>
      );
    case "design-system":
      return (
        <div
          aria-hidden
          className="flex h-[68px] w-full items-center justify-center border-b border-border/50 bg-muted/40 px-3 py-2"
        >
          <div className="flex h-[48px] w-full items-center justify-center gap-1.5 rounded-md border border-border/80 bg-background px-2">
            <span className="size-5 rounded-full bg-foreground/85" />
            <span className="size-5 rounded-full bg-foreground/45" />
            <span className="size-5 rounded-full bg-foreground/20" />
            <span className="size-5 rounded-full border border-border bg-muted/70" />
          </div>
        </div>
      );
    case "motion":
      return (
        <div
          aria-hidden
          className="flex h-[68px] w-full items-center justify-center border-b border-border/50 bg-muted/40 px-3 py-2"
        >
          <div className="flex h-[48px] w-full flex-col justify-between rounded-md border border-border/80 bg-background p-2">
            <span className="mx-auto size-4 rounded-full border border-foreground/25 bg-foreground/10" />
            <div className="flex items-center gap-1">
              <span className="h-1 flex-1 rounded-full bg-foreground/20" />
              <span className="h-1 w-6 rounded-full bg-foreground/10" />
            </div>
          </div>
        </div>
      );
    default: {
      return (
        <div
          aria-hidden
          className="flex h-[68px] w-full items-center justify-center border-b border-border/50 bg-muted/40 px-3 py-2"
        >
          <div className="flex h-[48px] w-full items-center justify-center rounded-md border border-border/80 bg-background">
            <BoxesIcon className="size-4 text-muted-foreground/60" />
          </div>
        </div>
      );
    }
  }
}

function LauncherRemoteSubagentCard(props: {
  readonly threadRef: ScopedThreadRef;
  readonly row: ThreadSubagentOverviewRow;
  readonly subagent: OrchestrationV2Subagent & {
    readonly remoteChild: NonNullable<OrchestrationV2Subagent["remoteChild"]>;
  };
  readonly providersByEnvironment: ReadonlyMap<string, ReadonlyArray<ServerProvider>>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { row, subagent } = props;
  const { remoteChild } = subagent;
  const title = formatSubagentDisplayTitle(nonEmptyTitle(subagent.title) ?? gt`Subagent`);
  const opener = useLinkedThreadOpener(props.threadRef, remoteChild, title);
  const provider = props.providersByEnvironment
    .get(remoteChild.environmentId)
    ?.find((entry) => entry.instanceId === subagent.providerInstanceId);
  const statusLabel = threadRelationshipStatusLabel(row.status, messages);

  return (
    <button
      type="button"
      disabled={opener === null}
      onClick={() => opener?.open(opener.mode === "linked" ? "panel" : "primary")}
      className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl bg-muted/65 px-3 py-2.5 text-left transition-colors hover:bg-muted disabled:cursor-default disabled:opacity-60"
    >
      <EnvironmentSubagentAvatar
        environmentId={props.threadRef.environmentId}
        providerInstanceId={subagent.providerInstanceId}
        driver={provider?.driver}
        remote={remoteChild}
        status={row.status}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-xs font-medium text-foreground">{title}</span>
        <span
          className={cn(
            "truncate text-2xs",
            row.status === "failed"
              ? "text-destructive"
              : row.active
                ? "text-info"
                : "text-muted-foreground",
          )}
        >
          {statusLabel}
        </span>
      </span>
    </button>
  );
}

function LauncherSubagentCard(props: {
  readonly threadRef: ScopedThreadRef;
  readonly row: ThreadSubagentOverviewRow;
  readonly providers: ReadonlyArray<ServerProvider> | undefined;
  readonly providersByEnvironment: ReadonlyMap<string, ReadonlyArray<ServerProvider>>;
  readonly onOpenThread: (childThreadId: ThreadId) => void;
  readonly onFallbackOpenAll?: (() => void) | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { row } = props;
  const { subagent, childShell, childThreadId, workflowGroup, status, active } = row;

  if (subagent?.remoteChild !== undefined) {
    return (
      <LauncherRemoteSubagentCard
        threadRef={props.threadRef}
        row={row}
        subagent={{ ...subagent, remoteChild: subagent.remoteChild }}
        providersByEnvironment={props.providersByEnvironment}
      />
    );
  }

  const title = formatSubagentDisplayTitle(
    nonEmptyTitle(workflowGroup?.workflow.workflowName) ??
      nonEmptyTitle(childShell?.title) ??
      nonEmptyTitle(subagent?.title) ??
      (subagent && subagent.prompt.trim().length > 0 ? promptTitle(subagent.prompt) : null) ??
      gt`Subagent`,
  );
  const childSelection =
    subagent?.origin === "app_owned" ? childShell?.modelSelection : subagent?.modelSelection;
  const providerInstanceId =
    childSelection?.instanceId ?? subagent?.providerInstanceId ?? childShell?.providerInstanceId;
  const provider = props.providers?.find((entry) => entry.instanceId === providerInstanceId);
  const driver = provider?.driver ?? subagent?.driver;
  const attentionKind = childShell === null ? null : subagentRequest(childShell);
  const attentionLabel =
    attentionKind === "approval"
      ? gt`Needs approval`
      : attentionKind === "user_input"
        ? gt`Needs input`
        : null;
  const statusLabel = attentionLabel ?? threadRelationshipStatusLabel(status, messages);

  const handleOpen = () => {
    if (childThreadId !== null) {
      props.onOpenThread(childThreadId);
      return;
    }
    props.onFallbackOpenAll?.();
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl bg-muted/65 px-3 py-2.5 text-left transition-colors hover:bg-muted"
    >
      {providerInstanceId ? (
        <EnvironmentSubagentAvatar
          environmentId={props.threadRef.environmentId}
          providerInstanceId={providerInstanceId}
          driver={driver}
          status={status}
        />
      ) : (
        <span
          aria-hidden
          className="relative inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border/70 bg-background"
        >
          <BotIcon className="size-3.5 text-muted-foreground" />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-xs font-medium text-foreground">{title}</span>
        <span
          className={cn(
            "truncate text-2xs",
            attentionLabel !== null
              ? "text-warning-foreground"
              : status === "failed"
                ? "text-destructive"
                : active
                  ? "text-info"
                  : "text-muted-foreground",
          )}
        >
          {statusLabel}
        </span>
      </span>
    </button>
  );
}

function sideChatStatusDotClass(sideChat: ThreadSideChatResource): string {
  if (sideChat.attention !== null) return "bg-warning";
  if (sideChat.status === "failed" || sideChat.status === "error") return "bg-destructive";
  if (sideChat.active) return "bg-info";
  if (sideChat.status === "completed") return "bg-success";
  return "bg-muted-foreground/50";
}

function LauncherSideChatCard(props: {
  readonly sideChat: ThreadSideChatResource;
  readonly onOpenThread: (sideChatThreadId: ThreadId) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { sideChat } = props;
  const title = nonEmptyTitle(sideChat.title) ?? gt`Side chat`;
  const attentionLabel =
    sideChat.attention === "approval"
      ? gt`Needs approval`
      : sideChat.attention === "user_input"
        ? gt`Needs input`
        : null;
  const statusLabel = attentionLabel ?? threadRelationshipStatusLabel(sideChat.status, messages);

  return (
    <button
      type="button"
      onClick={() => props.onOpenThread(sideChat.threadId)}
      className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl bg-muted/65 px-3 py-2.5 text-left transition-colors hover:bg-muted"
    >
      <span
        aria-hidden
        className="relative inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border/70 bg-background text-muted-foreground"
      >
        <MessagesSquareIcon className="size-3.5" />
        <span
          className={cn(
            "absolute -right-px -bottom-px size-2 rounded-full ring-2 ring-background",
            sideChatStatusDotClass(sideChat),
          )}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-xs font-medium text-foreground">{title}</span>
        <span
          className={cn(
            "truncate text-2xs",
            attentionLabel !== null
              ? "text-warning-foreground"
              : sideChat.status === "failed" || sideChat.status === "error"
                ? "text-destructive"
                : sideChat.active
                  ? "text-info"
                  : "text-muted-foreground",
          )}
        >
          {statusLabel}
        </span>
      </span>
    </button>
  );
}

export function RightPanelThreadLauncherSections(props: {
  readonly target: AppPanelTarget;
  readonly data: ThreadLauncherResourcesData;
  readonly onAddSubagents?: (() => void) | undefined;
  readonly subagentsAvailable: boolean;
  readonly onAddDevice: () => void;
  readonly deviceAvailable: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const openArtifact = useOpenArtifact(props.target.threadRef);
  const [expandedSideChatsKey, setExpandedSideChatsKey] = useState<string | null>(null);
  const { artifacts, baseTables, subagentRows, subagentsTotalCount, sideChats, devices } =
    props.data;
  const threadScopeKey = scopedThreadKey(props.target.threadRef);
  const sideChatsExpanded = expandedSideChatsKey === threadScopeKey;
  const visibleSideChats = sideChatsExpanded
    ? sideChats
    : sideChats.slice(0, DEFAULT_MAX_LAUNCHER_SIDE_CHATS);
  const hasMoreSideChats = sideChats.length > DEFAULT_MAX_LAUNCHER_SIDE_CHATS;

  const openBaseTable = (table: ThreadBaseTableResource) => {
    useRightPanelStore.getState().openApp(props.target.threadRef, {
      projectId: table.projectId,
      appId: BOTTEGA_BASE_APP_ID,
      name: "Base",
      route: table.route,
    });
  };

  const openChildThread = (childThreadId: ThreadId) => {
    openSideThread({
      threadRef: scopeThreadRef(props.target.threadRef.environmentId, childThreadId),
      panelRef: props.target.threadRef,
      intent: "primary",
      navigate: (ref) =>
        void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(ref),
        }),
    });
  };

  const openDevice = (device: ThreadDeviceResource) => {
    useRightPanelStore.getState().openDevice(props.target.threadRef, {
      hostId: device.hostId,
      deviceId: device.deviceId,
      platform: device.platform,
      name: device.name,
    });
  };

  return (
    <div data-testid="right-panel-thread-resources" className="flex w-full flex-col gap-4.5">
      {/* Artifacts — ONLY category with visual thumbnail preview cards */}
      {artifacts.length > 0 ? (
        <section aria-label={gt`Artifacts`} className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-2xs font-medium text-muted-foreground">
              <T>Artifacts</T>
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 @[340px]/launcher:grid-cols-2">
            {artifacts.map((artifact) => {
              const Icon = artifact.artifactType
                ? artifactTypeIcons[artifact.artifactType]
                : BoxesIcon;
              return (
                <button
                  key={artifact.key}
                  type="button"
                  onClick={() => void openArtifact(artifact.itemId)}
                  className="group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border border-border/80 bg-card text-left transition-colors hover:border-foreground/25"
                >
                  <ArtifactThumbnailStage type={artifact.artifactType} title={artifact.title} />
                  <span className="flex w-full items-center gap-1.5 px-2.5 py-2">
                    <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                      {artifact.title}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Base — concise flat tiles, no "All" entry on PC because PC Base opens directly to a table */}
      {baseTables.length > 0 ? (
        <section aria-label={gt`Base`} className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-2xs font-medium text-muted-foreground">
              <T>Base</T>
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 @[340px]/launcher:grid-cols-2">
            {baseTables.map((table) => (
              <button
                key={table.key}
                type="button"
                onClick={() => openBaseTable(table)}
                className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl bg-muted/65 px-3 py-2.5 text-left transition-colors hover:bg-muted"
              >
                <Table2Icon className="size-4 shrink-0 text-foreground" />
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                  {table.tableName}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Subagents — concise flat tiles with real Agent brand avatar + "All (N) ›" */}
      {subagentRows.length > 0 ? (
        <section aria-label={gt`Subagents`} className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-2xs font-medium text-muted-foreground">
              <T>Subagents</T>
            </span>
            {props.onAddSubagents && props.subagentsAvailable ? (
              <button
                type="button"
                onClick={props.onAddSubagents}
                className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span>
                  <T>
                    All (<Var>{subagentsTotalCount}</Var>)
                  </T>
                </span>
                <ChevronRight className="size-3" />
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-2 @[340px]/launcher:grid-cols-2">
            {subagentRows.map((row) => (
              <LauncherSubagentCard
                key={row.key}
                threadRef={props.target.threadRef}
                row={row}
                providers={props.data.providers}
                providersByEnvironment={props.data.providersByEnvironment}
                onOpenThread={openChildThread}
                onFallbackOpenAll={props.onAddSubagents}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Side chats — concise flat tiles matching Subagents, expandable inline when > 4 exist */}
      {sideChats.length > 0 ? (
        <section aria-label={gt`Side chats`} className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-2xs font-medium text-muted-foreground">{gt`Side chats`}</span>
            {hasMoreSideChats ? (
              <button
                type="button"
                aria-expanded={sideChatsExpanded}
                onClick={() => setExpandedSideChatsKey(sideChatsExpanded ? null : threadScopeKey)}
                className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {sideChatsExpanded ? (
                  <span>
                    <T>Show less</T>
                  </span>
                ) : (
                  <>
                    <span>
                      <T>
                        All (<Var>{sideChats.length}</Var>)
                      </T>
                    </span>
                    <ChevronRight className="size-3" />
                  </>
                )}
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-2 @[340px]/launcher:grid-cols-2">
            {visibleSideChats.map((sideChat) => (
              <LauncherSideChatCard
                key={sideChat.threadId}
                sideChat={sideChat}
                onOpenThread={openChildThread}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Devices — independent running device tiles with Apple/Android brand icons + "All ›" */}
      {devices.length > 0 ? (
        <section aria-label={gt`Devices`} className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-2xs font-medium text-muted-foreground">
              <T>Devices</T>
            </span>
            {props.deviceAvailable ? (
              <button
                type="button"
                onClick={props.onAddDevice}
                className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span>
                  <T>All</T>
                </span>
                <ChevronRight className="size-3" />
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-2 @[340px]/launcher:grid-cols-2">
            {devices.map((device) => {
              const subtitle = device.version
                ? gt`${{ version: device.version }} · Running`
                : gt({ context: "device status" })`Running`;
              return (
                <button
                  key={device.key}
                  type="button"
                  onClick={() => openDevice(device)}
                  className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl bg-muted/65 px-3 py-2.5 text-left transition-colors hover:bg-muted"
                >
                  <span
                    aria-hidden
                    className="relative inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border/70 bg-background text-foreground"
                  >
                    {device.platform === "ios" ? (
                      <AppleIcon className="size-3.5" />
                    ) : (
                      <AndroidIcon className="size-3.5" />
                    )}
                    <span className="absolute -right-px -bottom-px size-2 rounded-full bg-success ring-2 ring-background" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-xs font-medium text-foreground">
                      {device.name}
                    </span>
                    <span className="truncate text-2xs text-success-foreground">{subtitle}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/**
 * Wraps the right panel's native launcher list, expanding thread-associated resources above it
 * when present and falling back to the centered empty layout otherwise.
 */
export function RightPanelThreadLauncherShell(props: {
  readonly target: AppPanelTarget | undefined;
  readonly onAddSubagents?: (() => void) | undefined;
  readonly subagentsAvailable: boolean;
  readonly onAddDevice: () => void;
  readonly deviceAvailable: boolean;
  readonly children: ReactNode;
}) {
  const data = useThreadLauncherResources(props.target);
  const expanded = data.hasAny && props.target !== undefined;

  return (
    <div
      className={cn(
        "@container/launcher flex w-full justify-center",
        expanded ? "my-0" : "my-auto",
      )}
    >
      <div
        className={cn("w-full py-6", expanded ? "flex max-w-[396px] flex-col gap-5" : "max-w-xs")}
      >
        {expanded && props.target ? (
          <>
            <RightPanelThreadLauncherSections
              target={props.target}
              data={data}
              onAddSubagents={props.onAddSubagents}
              subagentsAvailable={props.subagentsAvailable}
              onAddDevice={props.onAddDevice}
              deviceAvailable={props.deviceAvailable}
            />
            <div className="border-t border-border/60" />
          </>
        ) : null}
        <div>
          <h3
            className={cn(
              expanded
                ? "mb-1.5 px-0.5 text-2xs font-medium text-muted-foreground"
                : "mb-3 text-center font-medium text-foreground text-sm",
            )}
          >
            <T>Open a surface</T>
          </h3>
          {props.children}
        </div>
      </div>
    </div>
  );
}
