/**
 * [INPUT]: Active route params, thread inspector availability, and pull request navigation params.
 * [OUTPUT]: Third-column pull request inspector target builders, header props, anchor consumption, and opening hook.
 * [POS]: Keeps Bottega's wide-screen third-column pull request opening logic out of inherited screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRoute } from "@react-navigation/native";
import { parsePullRequestAnchor, pullRequestLinkCommit } from "@t3tools/shared/pullRequestAnchor";

import type { AppBarProps } from "../../../../components/ui/AppBar.types";
import type { PullRequestParams } from "../../../pull-requests/usePullRequestDiff";
import {
  useOpenThreadInspector,
  type PullRequestInspectorTarget,
} from "../../../threads/thread-inspector-navigation";

export type PullRequestInspectorPresentation =
  | {
      readonly onMaximize: () => void;
      readonly onUpdateParams: (next: Partial<PullRequestParams>) => void;
    }
  | {
      readonly onClose: () => void;
    };

export function buildPullRequestInspectorTarget(input: {
  readonly source: { readonly environmentId: string; readonly threadId: string };
  readonly pullRequest: PullRequestParams;
  readonly returnToMode?: "git" | undefined;
}): PullRequestInspectorTarget {
  return {
    type: "pullRequest",
    environmentId: input.source.environmentId,
    threadId: input.source.threadId,
    pullRequest: input.pullRequest,
    ...(input.returnToMode ? { returnToMode: input.returnToMode } : {}),
  };
}

export function resolvePullRequestInspectorBackAction(input: {
  readonly returnToMode: PullRequestInspectorTarget["returnToMode"];
  readonly onOpenGit?: (() => void) | undefined;
  readonly onOpenOverview?: (() => void) | undefined;
}): (() => void) | undefined {
  if (input.returnToMode === "git" && input.onOpenGit) {
    return input.onOpenGit;
  }
  return input.onOpenOverview;
}

export function consumePullRequestInspectorAnchor(
  presentation: PullRequestInspectorPresentation | undefined,
): void {
  if (presentation && "onUpdateParams" in presentation) {
    presentation.onUpdateParams({ navigationUrl: undefined, navigationId: undefined });
  }
}

/**
 * Opens a diff/code drill-in from a pull request anchor and consumes the anchor
 * on an inspector-hosted PR so going Back does not re-open the file screen.
 */
export function openPullRequestAnchorFile(input: {
  readonly params: PullRequestParams;
  readonly presentation: PullRequestInspectorPresentation | undefined;
  readonly navigate: (
    routeName: "PullRequestFile",
    params: PullRequestParams & { readonly path: string; readonly commit?: string },
  ) => void;
}): boolean {
  const target = parsePullRequestAnchor(input.params.navigationUrl);
  if (target?.kind !== "diff" && target?.kind !== "code") return false;
  consumePullRequestInspectorAnchor(input.presentation);
  const commit = pullRequestLinkCommit(input.params.navigationUrl);
  input.navigate("PullRequestFile", {
    ...input.params,
    path: "",
    ...(commit ? { commit } : {}),
  });
  return true;
}

export function pullRequestInspectorAppBarProps(input: {
  readonly presentation: PullRequestInspectorPresentation | undefined;
  readonly usesSplitView: boolean;
  readonly returnToList: () => void;
  readonly maximizeLabel: string;
}): Pick<AppBarProps, "onBack" | "onClose" | "leadingAction"> {
  if (!input.presentation) {
    return { onBack: input.usesSplitView ? undefined : input.returnToList };
  }
  if ("onClose" in input.presentation) {
    return { onClose: input.presentation.onClose };
  }
  return {
    onBack: undefined,
    leadingAction: {
      accessibilityLabel: input.maximizeLabel,
      icon: "arrow.up.left.and.arrow.down.right",
      onPress: input.presentation.onMaximize,
    },
  };
}

function firstParam(value: string | string[] | undefined): string | undefined {
  const text = Array.isArray(value) ? value[0] : value;
  return text?.trim() ? text : undefined;
}

/**
 * Opens a pull request in the active thread's third column when the window
 * supports an inspector column; returns false on compact screens or outside a thread.
 */
export function useOpenPullRequestInInspector(options?: {
  readonly returnToMode?: "git" | undefined;
}): (params: PullRequestParams) => boolean {
  const route = useRoute();
  const openThreadInspector = useOpenThreadInspector();
  const routeParams = route.params as
    | {
        readonly environmentId?: string | string[];
        readonly threadId?: string | string[];
      }
    | undefined;
  const environmentId = firstParam(routeParams?.environmentId);
  const threadId = firstParam(routeParams?.threadId);
  const source = environmentId && threadId ? { environmentId, threadId } : null;

  return (params: PullRequestParams) => {
    if (!source) return false;
    return openThreadInspector(
      source,
      buildPullRequestInspectorTarget({
        source,
        pullRequest: params,
        returnToMode: options?.returnToMode,
      }),
    );
  };
}
