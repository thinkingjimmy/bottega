/**
 * [INPUT]: Active thread overview source, layout mode (wide vs compact sheet), and optional sheet-dismiss scheduler.
 * [OUTPUT]: Expanded thread-associated Artifacts, Base tables, Subagents, and active Devices plus native open actions.
 * [POS]: Shared data and navigation hook for both Mobile ThreadInspectorLauncherSheet and wide ThreadInspectorOverview.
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
  type ThreadArtifactResource,
  type ThreadBaseTableResource,
  type ThreadDeviceResource,
} from "@t3tools/client-runtime/bottega/thread-panel-resources";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  SubagentThreadTarget,
  ThreadSubagentOverviewRow,
} from "@t3tools/client-runtime/state/thread-subagents";
import {
  AuthPreviewOperateScope,
  AuthTerminalOperateScope,
  BOTTEGA_BASE_APP_ID,
  type ProjectId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { useRef } from "react";
import { Keyboard } from "react-native";

import * as Dialog from "../../../../components/ui/Dialog";
import { deviceEnvironment } from "../../../../state/device";
import { useEnvironmentServerConfig, useQuietThreadShell } from "../../../../state/entities";
import { useLinkedThreadReach } from "../../../../state/linkedThread";
import { previewEnvironment } from "../../../../state/preview";
import { useEnvironmentQuery } from "../../../../state/query";
import { useEnvironmentScope, usePreparedConnection } from "../../../../state/session";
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
import { prewarmPreviewTunnel } from "../../artifacts/previewTunnelBridge";
import { mobileApps } from "../../mobileApps";
import type { ThreadInspectorSurface } from "./threadInspectorOverview.logic";
import type { ThreadInspectorOverviewSource } from "./useThreadInspectorOverviewItems";

export interface MobileThreadInspectorResources {
  readonly projectId: ProjectId | null;
  readonly artifacts: ReadonlyArray<ThreadArtifactResource>;
  readonly baseTables: ReadonlyArray<ThreadBaseTableResource>;
  readonly subagentRows: ReadonlyArray<ThreadSubagentOverviewRow>;
  readonly subagentsTotalCount: number;
  readonly devices: ReadonlyArray<ThreadDeviceResource>;
  readonly reach: ReturnType<typeof useLinkedThreadReach>;
  readonly hasAny: boolean;
  readonly openArtifact: (artifact: ThreadArtifactResource) => void;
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
  const prepared = usePreparedConnection(source.environmentId);
  const canOpenArtifacts = useEnvironmentScope(source.environmentId, AuthPreviewOperateScope);
  const hasTerminalOperateScope = useEnvironmentScope(
    source.environmentId,
    AuthTerminalOperateScope,
  );

  const appsQuery = useEnvironmentQuery(
    projectId
      ? mobileApps.appList({
          environmentId: source.environmentId,
          input: { projectId, baseCatalog: true },
        })
      : null,
  );
  const artifacts = canOpenArtifacts ? deriveThreadArtifacts(turnItems, messages) : [];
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

  const openArtifactNow = async (artifact: ThreadArtifactResource) => {
    if (openingArtifactRef.current) return;
    openingArtifactRef.current = true;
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
      navigation.navigate("ThreadLocalPreview", {
        ...params,
        sessionKey,
      });
    };
    const opened = await openArtifactOnMobile({
      environmentId: source.environmentId,
      panelThreadId: source.threadId,
      source: { threadId: source.threadId, itemId: artifact.itemId },
      inInspector: false,
      strategy,
      resolveArtifact,
      openPreview,
      openLocalPreview: (target, url, ref) =>
        navigateLocalPreview({ environmentId: target.environmentId, url, artifact: ref }),
      openLocalPreviewFullScreen: navigateLocalPreview,
      openBrowserPreview: (params) => {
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
      },
      onBeforeNavigate: () => Keyboard.dismiss(),
    }).catch(() => false);
    openingArtifactRef.current = false;
    if (!opened) {
      Dialog.alert(
        gt`Could not open the artifact`,
        gt`The artifact may have been deleted or you may no longer have access.`,
      );
    }
  };

  const openArtifact = (artifact: ThreadArtifactResource) => {
    void Haptics.selectionAsync();
    runAction(() => {
      void openArtifactNow(artifact);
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
    artifacts,
    baseTables,
    subagentRows,
    subagentsTotalCount: overview.totalCount,
    devices,
    reach,
    hasAny:
      artifacts.length > 0 ||
      baseTables.length > 0 ||
      subagentRows.length > 0 ||
      devices.length > 0,
    openArtifact,
    openBaseTable,
    openAllBase,
    openSubagent,
    openDevice,
  };
}
