/**
 * [INPUT]: Thread, agents, browser, and device targets and the inspector's navigation.
 * [OUTPUT]: The active preview and full-screen escapes for the column or sheet.
 * [POS]: Hosts thread-scoped content inside the workspace inspector.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useIsFocused, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { use, type ReactNode } from "react";
import { View } from "react-native";

import { AppBar } from "../../components/ui/AppBar";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { BrowserPreviewScreen } from "../browser/BrowserPreviewRouteScreen";
import { LocalPreviewScreen } from "../browser/LocalPreviewRouteScreen";
import { DevicePreviewScreen } from "../devices/DevicePreviewRouteScreen";
import {
  WorkspaceContentWidthContext,
  WorkspaceSettledContentWidthContext,
} from "../layout/workspace-content-width";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import {
  ThreadInspectorNavigationContext,
  useOpenThreadInspector,
  type ThreadInspectorTarget,
} from "./thread-inspector-navigation";
import { linkedThreadRouteParams } from "./linkedThreadRoute";
import { LinkedThreadView } from "./LinkedThreadSheet";
import type { ThreadInspectorPresentation } from "./thread-inspector-header";
import { ThreadPreviewRoute } from "./thread-preview-route";
import { ThreadAgentsList } from "./ThreadAgentsSheet";
import { useOpenLinkedThread, useOpenLinkedThreadRead } from "./useOpenLinkedThread";

/** A thread shown beside or over the workspace does not take the workspace's content width. */
export function InspectorContentScope({ children }: { readonly children: ReactNode }) {
  return (
    <WorkspaceContentWidthContext value={null}>
      <WorkspaceSettledContentWidthContext value={null}>
        {children}
      </WorkspaceSettledContentWidthContext>
    </WorkspaceContentWidthContext>
  );
}

export function ThreadInspectorPreview(props: {
  readonly target: ThreadInspectorTarget;
  readonly onBack?: () => void;
  readonly onClose: () => void;
  readonly onOpen: (target: ThreadInspectorTarget) => void;
  readonly renderThread: (
    props: StaticScreenProps<{ readonly environmentId: string; readonly threadId: string }> & {
      readonly inspectorPresentation: ThreadInspectorPresentation;
    },
  ) => ReactNode;
}) {
  const navigation = useNavigation();
  const focused = useIsFocused();
  const closeSheet = use(InspectorSheetContext);
  const { target } = props;
  const present = (open: () => void) => (closeSheet ? closeSheet(open) : open());
  const maximizeDevice = (deviceKey: string | null) => {
    props.onOpen({ ...target, deviceKey: deviceKey ?? undefined });
    present(() =>
      navigation.navigate("ThreadDevicePreview", {
        environmentId: target.environmentId,
        threadId: target.threadId,
        deviceKey: deviceKey ?? undefined,
      }),
    );
  };
  if (!focused) return null;
  return (
    <ThreadInspectorNavigationContext value={props.onOpen}>
      <InspectorContentScope>
        {target.type === "agents" ? (
          <InspectorAgents target={target} />
        ) : target.type === "browser" ? (
          <BrowserPreviewScreen
            key={`${target.environmentId}:${target.threadId}:${target.tabId ?? ""}`}
            environmentId={EnvironmentId.make(target.environmentId)}
            threadId={ThreadId.make(target.threadId)}
            initialTabId={target.tabId ?? null}
            onClose={props.onClose}
            // bottega: Offer fullscreen escape from the third-column browser preview.
            onMaximize={(tabId) => {
              props.onOpen({ ...target, tabId: tabId ?? undefined });
              present(() =>
                navigation.navigate("ThreadBrowserPreview", {
                  environmentId: target.environmentId,
                  threadId: target.threadId,
                  ...(tabId === null ? {} : { tabId }),
                }),
              );
            }}
          />
        ) : target.type === "localPreview" && target.url ? (
          <LocalPreviewScreen
            key={`${target.environmentId}:${target.url}`}
            environmentId={EnvironmentId.make(target.environmentId)}
            url={target.url}
            // bottega: Let artifact local previews switch to the streamed browser in-pane or preserve metadata on maximize.
            artifact={target.artifact}
            onOpenBrowserTab={({ threadId, tabId }) =>
              props.onOpen({
                type: "browser",
                environmentId: target.environmentId,
                threadId,
                tabId,
              })
            }
            onClose={props.onClose}
            onMaximize={(url) => {
              props.onOpen({ ...target, url });
              present(() =>
                navigation.navigate("ThreadLocalPreview", {
                  environmentId: target.environmentId,
                  url,
                  ...(target.artifact ? { artifact: target.artifact } : {}),
                }),
              );
            }}
          />
        ) : target.type === "linkedThread" && target.linked ? (
          <LinkedThread
            key={`${target.linked.viaEnvironmentId}:${target.environmentId}:${target.threadId}`}
            thread={target}
            linked={target.linked}
            present={present}
            onBack={props.onBack}
          />
        ) : target.type === "device" ? (
          <DevicePreviewScreen
            key={`${target.environmentId}:${target.threadId}`}
            environmentId={EnvironmentId.make(target.environmentId)}
            threadId={ThreadId.make(target.threadId)}
            initialDeviceKey={target.deviceKey}
            onClose={props.onClose}
            onMaximize={maximizeDevice}
          />
        ) : (
          <View className="flex-1 bg-screen">
            <ThreadPreviewRoute environmentId={target.environmentId} threadId={target.threadId}>
              {(route) =>
                props.renderThread({
                  route,
                  inspectorPresentation: {
                    ...(props.onBack ? { onBack: props.onBack } : {}),
                    onMaximize: () =>
                      present(() =>
                        navigation.navigate("ThreadInspectorFullscreen", {
                          environmentId: route.params.environmentId,
                          threadId: route.params.threadId,
                        }),
                      ),
                  },
                })
              }
            </ThreadPreviewRoute>
          </View>
        )}
      </InspectorContentScope>
    </ThreadInspectorNavigationContext>
  );
}

function InspectorAgents(props: {
  readonly target: Pick<ThreadInspectorTarget, "environmentId" | "threadId">;
}) {
  const gt = useGT();
  const openInspector = useOpenThreadInspector();
  const openThread = useOpenLinkedThread();
  const openLinkedThread = useOpenLinkedThreadRead();
  const source = {
    environmentId: EnvironmentId.make(props.target.environmentId),
    threadId: ThreadId.make(props.target.threadId),
  };
  return (
    <View className="flex-1 bg-screen" testID="thread-inspector-agents">
      <AppBar title={gt`Agents`} hideBottomBorder />
      <ScreenContent insetHorizontal={false}>
        <ThreadAgentsList
          target={source}
          onOpen={(child, title) => {
            if (child.linked) {
              openLinkedThread(child, child.linked, title, { source, fromAgents: true });
              return;
            }
            if (
              openInspector(source, {
                type: "thread",
                environmentId: child.environmentId,
                threadId: child.threadId,
                fromAgents: true,
              })
            ) {
              return;
            }
            openThread(child);
          }}
        />
      </ScreenContent>
    </View>
  );
}

/** A linked environment's read-only thread in the inspector; Maximize gives it the whole screen. */
function LinkedThread(props: {
  readonly thread: Pick<ThreadInspectorTarget, "environmentId" | "threadId">;
  readonly linked: NonNullable<ThreadInspectorTarget["linked"]>;
  readonly present: (open: () => void) => void;
  readonly onBack?: () => void;
}) {
  const navigation = useNavigation();
  const params = linkedThreadRouteParams(
    {
      environmentId: EnvironmentId.make(props.thread.environmentId),
      threadId: ThreadId.make(props.thread.threadId),
    },
    {
      viaEnvironmentId: EnvironmentId.make(props.linked.viaEnvironmentId),
      label: props.linked.label,
    },
    props.linked.title ?? null,
  );
  return (
    <LinkedThreadView
      target={{
        viaEnvironmentId: EnvironmentId.make(params.viaEnvironmentId),
        environmentId: EnvironmentId.make(params.environmentId),
        threadId: ThreadId.make(params.threadId),
        label: params.label,
        title: params.title ?? null,
      }}
      presentation={{
        ...(props.onBack ? { onBack: props.onBack } : {}),
        onMaximize: () =>
          props.present(() => navigation.navigate("LinkedThreadFullscreen", params)),
      }}
    />
  );
}
