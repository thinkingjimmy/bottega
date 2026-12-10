/**
 * [INPUT]: Pull request inspector target, inspector navigation callbacks, and presentation wrapper.
 * [OUTPUT]: Third-column and full-screen modal hosts for PullRequestRouteScreen.
 * [POS]: Renders thread-opened pull requests inside the workspace third column and maximizes them full-screen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { use } from "react";
import { Keyboard, Platform } from "react-native";

import { useHardwareBack } from "../../../../lib/backHandler";
import { InspectorOverviewContext } from "../../../layout/inspector-bar-store";
import {
  WorkspaceContentWidthContext,
  WorkspaceSettledContentWidthContext,
} from "../../../layout/workspace-content-width";
import { PullRequestRouteScreen } from "../../../pull-requests/PullRequestRouteScreen";
import type { PullRequestParams } from "../../../pull-requests/usePullRequestDiff";
import {
  ThreadInspectorNavigationContext,
  type PullRequestInspectorTarget,
  type ThreadInspectorTarget,
} from "../../../threads/thread-inspector-navigation";
import { resolvePullRequestInspectorBackAction } from "./pullRequestInspector";

export function PullRequestInspectorPane(props: {
  readonly target: PullRequestInspectorTarget;
  readonly onOpen: (target: ThreadInspectorTarget) => void;
  readonly onOpenGit?: (() => void) | undefined;
  readonly present: (open: () => void) => void;
}) {
  const navigation = useNavigation();
  const openOverview = use(InspectorOverviewContext);
  const { target } = props;
  const { pullRequest } = target;
  const backAction = resolvePullRequestInspectorBackAction({
    returnToMode: target.returnToMode,
    onOpenGit: props.onOpenGit,
    onOpenOverview: openOverview ?? undefined,
  });

  useHardwareBack(Platform.OS === "android" && backAction !== undefined, () => {
    if (Keyboard.isVisible()) return false;
    backAction?.();
    return true;
  });

  const handleOpenNestedTarget = (next: ThreadInspectorTarget) => {
    if (
      next.type === "pullRequest" &&
      next.returnToMode === undefined &&
      target.returnToMode !== undefined
    ) {
      props.onOpen({ ...next, returnToMode: target.returnToMode });
      return;
    }
    props.onOpen(next);
  };

  return (
    <ThreadInspectorNavigationContext value={handleOpenNestedTarget}>
      <InspectorOverviewContext value={backAction ?? null}>
        <PullRequestRouteScreen
          key={`${pullRequest.environmentId}:${pullRequest.projectId}:${pullRequest.host ?? ""}:${pullRequest.repository}:${pullRequest.number}`}
          route={{ params: pullRequest }}
          inspectorPresentation={{
            onMaximize: () =>
              props.present(() => navigation.navigate("PullRequestFullscreen", pullRequest)),
            onUpdateParams: (next) =>
              props.onOpen({
                ...target,
                pullRequest: { ...pullRequest, ...next },
              }),
          }}
        />
      </InspectorOverviewContext>
    </ThreadInspectorNavigationContext>
  );
}

export function PullRequestFullscreenRouteScreen(props: StaticScreenProps<PullRequestParams>) {
  const navigation = useNavigation();
  return (
    <WorkspaceContentWidthContext value={null}>
      <WorkspaceSettledContentWidthContext value={null}>
        <PullRequestRouteScreen
          route={props.route}
          inspectorPresentation={{ onClose: () => navigation.goBack() }}
        />
      </WorkspaceSettledContentWidthContext>
    </WorkspaceContentWidthContext>
  );
}
