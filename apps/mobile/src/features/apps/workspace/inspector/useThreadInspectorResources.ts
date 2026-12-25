/**
 * [INPUT]: Active thread overview source, layout mode (wide vs compact sheet), and optional sheet-dismiss scheduler.
 * [OUTPUT]: Expanded thread-associated (and group-aggregated for grouped threads) Artifacts, Pull Requests, Base tables, Subagents, and active Devices plus native open actions.
 * [POS]: Shared data, retained phone previews, and navigation for ThreadInspectorLauncherSheet and wide ThreadInspectorOverview.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation } from "@react-navigation/native";
import {
  deriveThreadArtifacts,
  deriveThreadBaseTables,
  deriveThreadDeviceResources,
  indexKnownBaseTables,
  selectLauncherSubagentRows,
  type ThreadBaseTableResource,
  type ThreadDeviceResource,
} from "@t3tools/client-runtime/bottega/thread-panel-resources";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  SubagentThreadTarget,
  ThreadSubagentOverviewRow,
} from "@t3tools/client-runtime/state/thread-subagents";
import { AuthPreviewOperateScope, AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId, type ProjectId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, type OpenArtifactSummary } from "@t3tools/contracts/bottega";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { useRef } from "react";
import { Keyboard } from "react-native";

import * as Dialog from "../../../../components/ui/Dialog";
import { useNavigateToPullRequest } from "../../../../native/useOpenPullRequest";
import { deviceEnvironment } from "../../../../state/device";
import {
  useEnvironmentServerConfig,
  useQuietThreadShell,
  useServerConfigs,
} from "../../../../state/entities";
import { useLinkedThreadReach } from "../../../../state/linkedThread";
import { previewEnvironment } from "../../../../state/preview";
import { usePullRequestObservationsReconciler } from "../../../../state/pull-request-observations";
import { useEnvironmentQuery } from "../../../../state/query";
import { serverEnvironment } from "../../../../state/server";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  usePreparedConnection,
} from "../../../../state/session";
import { environmentThreadDetails } from "../../../../state/threads";
import { useAtomCommand } from "../../../../state/use-atom-command";
import { useOpenLocalPreview } from "../../../browser/useOpenLocalPreview";
import { useThreadSubagentsOverview } from "../../../threads/ThreadAgentsSheet";
import { useOpenThreadInspector } from "../../../threads/thread-inspector-navigation";
import { useOpenLinkedThreadRead } from "../../../threads/useOpenLinkedThread";
import {
  artifactPreviewSessionKey,
  openArtifactOnMobile,
  resolveArtifactOpenStrategy,
  type LocalPreviewArtifactRef,
} from "../../artifacts/artifactOpenMode.logic";
import { presentResolvedCard, recentCards } from "../../artifacts/recentArtifactSessions";
import { prewarmPreviewTunnel } from "../../artifacts/previewTunnelBridge";
import { mobileApps } from "../../mobileApps";
import {
  openSpaceArtifact,
  openSpaceArtifactStreamed,
  showRecentSpaceArtifact,
} from "../../space/spaceAdapter";
import { spaceArtifactItemKey } from "../../space/spaceScreen.logic";
import { useQuietGroupMemberShells } from "../ThreadGroupCapsule";
import {
  deriveGroupInspectorArtifacts,
  deriveGroupInspectorPullRequests,
  type MobileInspectorArtifactResource,
  type MobileInspectorPullRequestResource,
} from "./groupInspectorResources.logic";
import { useOpenPullRequestInInspector } from "./pullRequestInspector";
import type { ThreadInspectorSurface } from "./threadInspectorOverview.logic";
import type { ThreadInspectorOverviewSource } from "./useThreadInspectorOverviewItems";

const EMPTY_OPEN_ARTIFACTS_MAP: ReadonlyMap<
  EnvironmentId,
  ReadonlyArray<OpenArtifactSummary>
> = new Map();
const EMPTY_OPEN_ARTIFACTS_MAP_ATOM = Atom.make(EMPTY_OPEN_ARTIFACTS_MAP);

/** Queries `mobileApps.openArtifactList` only for the environments participating in a group. */
const groupOpenArtifactsByEnvironmentAtomFamily = Atom.family((serializedEnvIds: string) => {
  const envIds = (JSON.parse(serializedEnvIds) as ReadonlyArray<string>).map((id) =>
    EnvironmentId.make(id),
  );
  return Atom.make((get): ReadonlyMap<EnvironmentId, ReadonlyArray<OpenArtifactSummary>> => {
    const previous = Option.getOrElse(
      get.self<ReadonlyMap<EnvironmentId, ReadonlyArray<OpenArtifactSummary>>>(),
      () => EMPTY_OPEN_ARTIFACTS_MAP,
    );
    const next = new Map<EnvironmentId, ReadonlyArray<OpenArtifactSummary>>();
    for (const envId of envIds) {
      const result = get(mobileApps.openArtifactList({ environmentId: envId, input: {} }));
      const list =
        AsyncResult.getOrElse(result, () => null)?.artifacts ?? previous.get(envId) ?? null;
      if (list) next.set(envId, list);
    }
    return next;
  }).pipe(Atom.withLabel(`mobile-group-open-artifacts:${serializedEnvIds}`));
});

export interface MobileThreadInspectorResources {
  readonly projectId: ProjectId | null;
  readonly isGrouped: boolean;
  readonly artifacts: ReadonlyArray<MobileInspectorArtifactResource>;
  readonly pullRequests: ReadonlyArray<MobileInspectorPullRequestResource>;
  readonly baseTables: ReadonlyArray<ThreadBaseTableResource>;
  readonly subagentRows: ReadonlyArray<ThreadSubagentOverviewRow>;
  readonly subagentsTotalCount: number;
  readonly devices: ReadonlyArray<ThreadDeviceResource>;
  readonly reach: ReturnType<typeof useLinkedThreadReach>;
  readonly hasAny: boolean;
  readonly openArtifact: (artifact: MobileInspectorArtifactResource) => void;
  readonly openPullRequest: (pullRequest: MobileInspectorPullRequestResource) => void;
  readonly openBaseTable: (table: ThreadBaseTableResource) => void;
  readonly openAllBase: () => void;
  readonly openSubagent: (target: SubagentThreadTarget | null, title: string | null) => void;
  readonly openDevice: (device: ThreadDeviceResource) => void;
}

export function useThreadInspectorResources(
  source: ThreadInspectorOverviewSource,
  options: {
    readonly supportsInspectorColumn: boolean;
    readonly onOpenSurface: (surface: ThreadInspectorSurface) => void;
    readonly scheduleAction?: (action: () => void) => void;
  },
): MobileThreadInspectorResources {
  const gt = useGT();
  const messages = useMessages();
  const navigation = useNavigation();
  const openInspector = useOpenThreadInspector();
  const openLocalPreview = useOpenLocalPreview();
  const openLinkedRead = useOpenLinkedThreadRead();
  const openPullRequestInInspector = useOpenPullRequestInInspector();
  const navigateToPullRequest = useNavigateToPullRequest({
    openInInspector: options.supportsInspectorColumn ? openPullRequestInInspector : undefined,
  });
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const resolveArtifact = useAtomCommand(previewEnvironment.resolveArtifact, {
    reportFailure: false,
  });
  const openingArtifactRef = useRef(false);

  const threadRef = scopeThreadRef(source.environmentId, source.threadId);
  const threadShell = useQuietThreadShell(threadRef);
  const projectId = threadShell?.projectId ?? null;
  const turnItems = useAtomValue(environmentThreadDetails.visibleTurnItemsAtom(threadRef));
  const serverConfig = useEnvironmentServerConfig(source.environmentId);
  const serverConfigs = useServerConfigs();
  const prepared = usePreparedConnection(source.environmentId);
  const canOpenArtifacts = useEnvironmentScope(source.environmentId, AuthPreviewOperateScope);
  const hasTerminalOperateScope = useEnvironmentScope(
    source.environmentId,
    AuthTerminalOperateScope,
  );

  // Aggregate Open Artifacts and Pull Requests across the whole group while keeping
  // Files, Base, Subagents, and Devices scoped to the currently viewed thread.
  const threadGroupsEnabled = useAtomValue(
    serverEnvironment.threadGroupsEnabledAtom(source.environmentId),
  );
  const activeGroupId =
    threadGroupsEnabled && threadShell?.archivedAt === null
      ? (threadShell.group?.id ?? null)
      : null;
  const groupMembers = useQuietGroupMemberShells(activeGroupId);
  const effectiveGroupMembers =
    activeGroupId !== null && threadShell !== null
      ? groupMembers.some(
          (member) =>
            member.environmentId === threadShell.environmentId && member.id === threadShell.id,
        )
        ? groupMembers
        : [threadShell, ...groupMembers]
      : [];
  const isGrouped = activeGroupId !== null && effectiveGroupMembers.length > 0;
  const groupEnvIdsKey = isGrouped
    ? JSON.stringify(
        [...new Set(effectiveGroupMembers.map((member) => String(member.environmentId)))].sort(),
      )
    : null;
  const openArtifactsByEnvironment = useAtomValue(
    groupEnvIdsKey !== null && canOpenArtifacts
      ? groupOpenArtifactsByEnvironmentAtomFamily(groupEnvIdsKey)
      : EMPTY_OPEN_ARTIFACTS_MAP_ATOM,
  );
  const reconcilePullRequests = usePullRequestObservationsReconciler();

  const appsQuery = useEnvironmentQuery(
    projectId
      ? mobileApps.appList({
          environmentId: source.environmentId,
          input: { projectId, baseCatalog: true },
        })
      : null,
  );
  const currentThreadArtifacts = canOpenArtifacts ? deriveThreadArtifacts(turnItems, messages) : [];
  const artifacts = canOpenArtifacts
    ? deriveGroupInspectorArtifacts({
        currentEnvironmentId: source.environmentId,
        currentThreadId: source.threadId,
        currentThreadArtifacts,
        groupMembers: isGrouped ? effectiveGroupMembers : [],
        openArtifactsByEnvironment,
        fallbackTitle: gt`Artifact`,
      })
    : [];
  const pullRequests = isGrouped
    ? deriveGroupInspectorPullRequests({
        currentEnvironmentId: source.environmentId,
        currentThreadId: source.threadId,
        groupMembers: effectiveGroupMembers,
        reconcileLinks: reconcilePullRequests,
      })
    : [];

  const baseTables =
    appsQuery.data === null
      ? []
      : deriveThreadBaseTables(turnItems, {
          projectId,
          knownTablesByProject: indexKnownBaseTables(appsQuery.data, projectId),
        });

  const overview = useThreadSubagentsOverview(
    { environmentId: source.environmentId, threadId: source.threadId },
    "sheet",
  );
  const subagentRows = selectLauncherSubagentRows(overview.rows);
  const reachSubagents = subagentRows.flatMap((row) =>
    row.subagent === null ? [] : [row.subagent],
  );
  const reach = useLinkedThreadReach(source.environmentId, reachSubagents);

  const devicesQuery = useEnvironmentQuery(
    deviceEnvironment.state({ environmentId: source.environmentId, input: {} }),
  );
  const devices = deriveThreadDeviceResources(devicesQuery.data, source.threadId);

  const runAction = (action: () => void) => {
    if (options.scheduleAction) {
      options.scheduleAction(action);
    } else {
      action();
    }
  };

  const openBrowserPreview = (params: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly tabId: string;
  }) => {
    if (
      options.supportsInspectorColumn &&
      openInspector(threadRef, {
        type: "browser",
        environmentId: params.environmentId,
        threadId: params.threadId,
        tabId: params.tabId,
      })
    ) {
      return;
    }
    navigation.navigate("ThreadBrowserPreview", params);
  };

  const openSiblingArtifactNow = async (
    artifact: MobileInspectorArtifactResource,
  ): Promise<boolean> => {
    const targetConfig =
      artifact.environmentId === source.environmentId
        ? serverConfig
        : (serverConfigs.get(artifact.environmentId) ?? null);
    const targetHasTerminalScope =
      artifact.environmentId === source.environmentId
        ? hasTerminalOperateScope
        : readEnvironmentScope(artifact.environmentId, AuthTerminalOperateScope);
    const strategy = resolveArtifactOpenStrategy({
      serverConfig: targetConfig,
      hasTerminalOperateScope: targetHasTerminalScope,
      hasTicketedAuth:
        artifact.environmentId !== source.environmentId ||
        Option.isNone(prepared) ||
        prepared.value.httpAuthorization !== null,
    });
    const sessionKey = spaceArtifactItemKey(artifact.environmentId, artifact.artifactId);

    if (strategy !== "streamed-browser") {
      if (!options.supportsInspectorColumn && showRecentSpaceArtifact(artifact, "space")) {
        Keyboard.dismiss();
        return true;
      }
      const opened = await openSpaceArtifact({
        environmentId: artifact.environmentId,
        artifactId: artifact.artifactId,
      }).catch(() => null);
      if (opened?.ok) {
        Keyboard.dismiss();
        if (
          options.supportsInspectorColumn &&
          openInspector(threadRef, {
            type: "localPreview",
            environmentId: artifact.environmentId,
            threadId: artifact.threadId,
            url: opened.value.url,
            sessionKey,
          })
        ) {
          return true;
        }
        navigation.navigate("ThreadLocalPreview", {
          environmentId: artifact.environmentId,
          url: opened.value.url,
          sessionKey,
          spaceArtifact: { artifact: opened.value.artifact, openedFrom: "space" },
        });
        return true;
      }
    }

    const streamed = await openSpaceArtifactStreamed({
      environmentId: artifact.environmentId,
      artifactId: artifact.artifactId,
    }).catch(() => null);
    if (streamed?.ok) {
      Keyboard.dismiss();
      openBrowserPreview({
        environmentId: artifact.environmentId,
        threadId: streamed.value.threadId,
        tabId: streamed.value.tabId,
      });
      return true;
    }
    return false;
  };

  const openArtifactNow = async (artifact: MobileInspectorArtifactResource) => {
    if (openingArtifactRef.current) return;
    openingArtifactRef.current = true;

    let opened = false;
    if (artifact.itemId === null) {
      opened = await openSiblingArtifactNow(artifact).catch(() => false);
    } else {
      const strategy = resolveArtifactOpenStrategy({
        serverConfig,
        hasTerminalOperateScope,
        hasTicketedAuth: Option.isNone(prepared) || prepared.value.httpAuthorization !== null,
      });
      if (strategy !== "streamed-browser") {
        prewarmPreviewTunnel(source.environmentId);
      }
      const navigateLocalPreview = (params: {
        readonly environmentId: typeof source.environmentId;
        readonly url: string;
        readonly artifact: LocalPreviewArtifactRef;
      }) => {
        const sessionKey = artifactPreviewSessionKey(params.environmentId, params.artifact);
        if (options.supportsInspectorColumn) {
          openLocalPreview(threadRef, params.url, params.artifact, sessionKey);
          return;
        }
        if (presentResolvedCard(params.environmentId, params.artifact, params.url)) return;
        navigation.navigate("ThreadLocalPreview", {
          ...params,
          sessionKey,
        });
      };
      opened = await openArtifactOnMobile({
        environmentId: source.environmentId,
        panelThreadId: source.threadId,
        source: { threadId: source.threadId, itemId: artifact.itemId },
        inInspector: false,
        strategy,
        recentCards,
        resolveArtifact,
        openPreview,
        openLocalPreview: (target, url, ref) =>
          navigateLocalPreview({ environmentId: target.environmentId, url, artifact: ref }),
        openLocalPreviewFullScreen: navigateLocalPreview,
        openBrowserPreview,
        onBeforeNavigate: () => Keyboard.dismiss(),
      }).catch(() => false);
    }

    openingArtifactRef.current = false;
    if (!opened) {
      Dialog.alert(
        gt`Could not open the artifact`,
        gt`The artifact may have been deleted or you may no longer have access.`,
      );
    }
  };

  const openArtifact = (artifact: MobileInspectorArtifactResource) => {
    void Haptics.selectionAsync();
    runAction(() => {
      void openArtifactNow(artifact);
    });
  };

  const openPullRequest = (pullRequest: MobileInspectorPullRequestResource) => {
    void Haptics.selectionAsync();
    runAction(() => {
      Keyboard.dismiss();
      void navigateToPullRequest(pullRequest.link.url, {
        environmentId: String(pullRequest.environmentId),
        projectId: String(pullRequest.projectId),
      });
    });
  };

  const openBaseTable = (table: ThreadBaseTableResource) => {
    void Haptics.selectionAsync();
    runAction(() => {
      Keyboard.dismiss();
      navigation.navigate("BottegaApp", {
        environmentId: source.environmentId,
        projectId: table.projectId,
        appId: BOTTEGA_BASE_APP_ID,
        route: table.route,
      });
    });
  };

  const openAllBase = () => {
    if (!projectId) return;
    void Haptics.selectionAsync();
    runAction(() => {
      Keyboard.dismiss();
      navigation.navigate("BottegaApp", {
        environmentId: source.environmentId,
        projectId,
        appId: BOTTEGA_BASE_APP_ID,
      });
    });
  };

  const openSubagent = (target: SubagentThreadTarget | null, title: string | null) => {
    if (target === null) {
      options.onOpenSurface("agents");
      return;
    }
    void Haptics.selectionAsync();
    runAction(() => {
      Keyboard.dismiss();
      if (target.linked !== undefined) {
        openLinkedRead(target, target.linked, title, {
          source: threadRef,
          replace: false,
          fromAgents: false,
        });
        return;
      }
      if (
        options.supportsInspectorColumn &&
        openInspector(threadRef, {
          type: "thread",
          environmentId: target.environmentId,
          threadId: target.threadId,
          fromAgents: false,
        })
      ) {
        return;
      }
      navigation.dispatch(
        StackActions.push("Thread", {
          environmentId: target.environmentId,
          threadId: target.threadId,
        }),
      );
    });
  };

  const openDevice = (device: ThreadDeviceResource) => {
    void Haptics.selectionAsync();
    runAction(() => {
      Keyboard.dismiss();
      if (options.supportsInspectorColumn) {
        navigation.setParams({
          inspector: {
            type: "device",
            environmentId: source.environmentId,
            threadId: source.threadId,
            deviceKey: device.key,
          },
        });
        return;
      }
      navigation.navigate("ThreadDevicePreview", {
        environmentId: String(source.environmentId),
        threadId: String(source.threadId),
        deviceKey: device.key,
      });
    });
  };

  return {
    projectId,
    isGrouped,
    artifacts,
    pullRequests,
    baseTables,
    subagentRows,
    subagentsTotalCount: overview.totalCount,
    devices,
    reach,
    hasAny:
      artifacts.length > 0 ||
      pullRequests.length > 0 ||
      baseTables.length > 0 ||
      subagentRows.length > 0 ||
      devices.length > 0,
    openArtifact,
    openPullRequest,
    openBaseTable,
    openAllBase,
    openSubagent,
    openDevice,
  };
}
