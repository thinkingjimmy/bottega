/**
 * [INPUT]: Thread surface availability, status summaries, and workspace inspector geometry.
 * [OUTPUT]: Visible surface descriptors, wide/compact routing actions, and preview handoffs that retain the original document.
 * [POS]: Pure projection and routing logic shared by ThreadInspectorOverview, ThreadInspectorLauncherSheet, and ThreadWorkspaceInspector.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";

import type { AppSymbolName } from "../../../../components/ui/AppSymbol";
import type { PullRequestParams } from "../../../pull-requests/usePullRequestDiff";
import type {
  ThreadInspectorMode,
  ThreadInspectorTarget,
} from "../../../threads/thread-inspector-navigation";
import type { LocalPreviewArtifactRef } from "../../artifacts/artifactOpenMode.logic";

export type ThreadInspectorSurface = "files" | "agents" | "browser" | "device";

export type ThreadInspectorDetailTone = "muted" | "live";

export interface ThreadInspectorOverviewItem {
  readonly key: ThreadInspectorSurface;
  readonly label: string;
  readonly icon: AppSymbolName;
  readonly detail?: string | undefined;
  readonly detailTone?: ThreadInspectorDetailTone | undefined;
}

export interface ThreadInspectorOverviewItemsInput {
  readonly hasWorkspace: boolean;
  readonly projectName?: string | null | undefined;
  readonly agentStatus?: string | undefined;
  readonly hasLiveAgents: boolean;
  readonly browserTabCount: number;
  readonly browserStatus?: string | undefined;
  readonly deviceCount: number;
  readonly deviceStatus?: string | undefined;
  readonly labels: {
    readonly files: string;
    readonly agents: string;
    readonly browser: string;
    readonly devices: string;
  };
}

/**
 * Builds the thread third-column surface list without duplicating Git controls
 * (which live in the top-bar ThreadDetailsSheet).
 */
export function buildThreadInspectorOverviewItems(
  input: ThreadInspectorOverviewItemsInput,
): ReadonlyArray<ThreadInspectorOverviewItem> {
  const items: ThreadInspectorOverviewItem[] = [];
  const trimmedProjectName = input.projectName?.trim() || undefined;

  if (input.hasWorkspace) {
    items.push({
      key: "files",
      label: input.labels.files,
      icon: "folder",
      detail: trimmedProjectName,
      detailTone: "muted",
    });
  }

  items.push({
    key: "agents",
    label: input.labels.agents,
    icon: "person.2",
    detail: input.agentStatus,
    detailTone: input.hasLiveAgents ? "live" : "muted",
  });

  if (input.browserTabCount > 0) {
    items.push({
      key: "browser",
      label: input.labels.browser,
      icon: "globe",
      detail: input.browserStatus,
      detailTone: "muted",
    });
  }

  if (input.deviceCount > 0) {
    items.push({
      key: "device",
      label: input.labels.devices,
      icon: "iphone",
      detail: input.deviceStatus,
      detailTone: "live",
    });
  }

  return items;
}

/**
 * Matches `apps/base/src/ui/BaseApp.tsx` `(max-width: 640px) and (pointer: coarse)` so Base's
 * "All" launcher button only appears where the destination renders Base's TableList screen.
 */
const MOBILE_BASE_TABLE_LIST_MAX_WIDTH = 640;

export function supportsMobileBaseTableList(windowWidth: number): boolean {
  return windowWidth <= MOBILE_BASE_TABLE_LIST_MAX_WIDTH;
}

/**
 * Drops launcher rows whose category is already expanded directly above in the sheet or overview.
 */
export function filterLauncherMoreItems(
  items: ReadonlyArray<ThreadInspectorOverviewItem>,
  expanded: {
    readonly hasExpandedAgents: boolean;
    readonly hasExpandedDevices: boolean;
  },
): ReadonlyArray<ThreadInspectorOverviewItem> {
  return items.filter((item) => {
    if (expanded.hasExpandedAgents && item.key === "agents") return false;
    if (expanded.hasExpandedDevices && item.key === "device") return false;
    return true;
  });
}

export type ThreadInspectorSurfaceAction =
  | { readonly kind: "inspector-mode"; readonly mode: "files" | "route" | "agents" }
  | { readonly kind: "inspector-preview"; readonly targetType: "device" }
  | {
      readonly kind: "route";
      readonly routeName: "ThreadFiles" | "ThreadAgents" | "ThreadDevicePreview";
    };

/**
 * Resolves whether opening a non-browser thread surface activates an in-place third-column
 * pane (wide screens) or navigates directly to its dedicated native route (compact screens).
 * Browser surfaces route through `useOpenThreadBrowserTab` to unify Open Artifact on-device opens.
 */
export function resolveThreadInspectorSurfaceAction(input: {
  readonly surface: Exclude<ThreadInspectorSurface, "browser">;
  readonly supportsInspectorColumn: boolean;
  readonly hasWorkspace: boolean;
  readonly hasRouteInspector: boolean;
}): ThreadInspectorSurfaceAction | null {
  if (input.surface === "files") {
    if (!input.hasWorkspace) return null;
    if (input.supportsInspectorColumn) {
      return { kind: "inspector-mode", mode: input.hasRouteInspector ? "route" : "files" };
    }
    return { kind: "route", routeName: "ThreadFiles" };
  }

  if (input.surface === "agents") {
    return input.supportsInspectorColumn
      ? { kind: "inspector-mode", mode: "agents" }
      : { kind: "route", routeName: "ThreadAgents" };
  }

  if (input.supportsInspectorColumn) {
    return { kind: "inspector-preview", targetType: input.surface };
  }

  return { kind: "route", routeName: "ThreadDevicePreview" };
}

export type ThreadInspectorCollapseHandoff =
  | {
      readonly kind: "navigate";
      readonly routeName: "ThreadFiles";
      readonly params: { readonly environmentId: string; readonly threadId: string };
    }
  | {
      readonly kind: "navigate";
      readonly routeName: "GitOverview";
      readonly params: { readonly environmentId: string; readonly threadId: string };
    }
  | {
      readonly kind: "navigate";
      readonly routeName: "ThreadAgents";
      readonly params: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };
    }
  | {
      readonly kind: "navigate";
      readonly routeName: "ThreadBrowserPreview";
      readonly params: {
        readonly environmentId: string;
        readonly threadId: string;
        readonly tabId?: string;
      };
    }
  | {
      readonly kind: "navigate";
      readonly routeName: "ThreadDevicePreview";
      readonly params: {
        readonly environmentId: string;
        readonly threadId: string;
        readonly deviceKey?: string;
      };
    }
  | {
      readonly kind: "navigate";
      readonly routeName: "ThreadLocalPreview";
      readonly params: {
        readonly environmentId: string;
        readonly url: string;
        readonly artifact?: LocalPreviewArtifactRef;
        readonly sessionKey?: string;
      };
    }
  | {
      readonly kind: "navigate";
      readonly routeName: "LinkedThread";
      readonly params: {
        readonly viaEnvironmentId: string;
        readonly environmentId: string;
        readonly threadId: string;
        readonly label: string;
        readonly title?: string;
      };
      /** Present when the child was opened from Agents so Back returns to Agents after collapse. */
      readonly underAgents?: {
        readonly environmentId: EnvironmentId;
        readonly threadId: ThreadId;
      };
    }
  | {
      readonly kind: "push";
      readonly routeName: "Thread";
      readonly params: { readonly environmentId: string; readonly threadId: string };
      /** Present when the child was opened from Agents so Back returns to Agents after collapse. */
      readonly underAgents?: {
        readonly environmentId: EnvironmentId;
        readonly threadId: ThreadId;
      };
    }
  | {
      readonly kind: "push";
      readonly routeName: "PullRequest";
      readonly params: PullRequestParams;
    };

/** Keep the page the user is reading and the document eligible for recovery distinct. */
export function localPreviewHandoff(
  target: { readonly url?: string; readonly artifact?: LocalPreviewArtifactRef },
  url: string,
) {
  const { artifact } = target;
  if (!artifact) return { url };
  return {
    url,
    artifact: target.url && !artifact.entryUrl ? { ...artifact, entryUrl: target.url } : artifact,
  };
}

/**
 * Applies any live in-pane selection (active browser tab, device, or local URL)
 * over the initial route target so collapsing the column keeps what is on screen.
 */
export function mergeInspectorLiveSelection(
  target: ThreadInspectorTarget | undefined,
  liveValue: string | null | undefined,
): ThreadInspectorTarget | undefined {
  if (target === undefined || !liveValue) return target;
  switch (target.type) {
    case "browser":
      return { ...target, tabId: liveValue };
    case "device":
      return { ...target, deviceKey: liveValue };
    case "localPreview":
      return { ...target, ...localPreviewHandoff(target, liveValue) };
    default:
      return target;
  }
}

/**
 * Hands a visibly open third-column surface (with its active target selection)
 * off to its matching compact route when a foldable closes or window resizes
 * below the third-column width threshold.
 */
export function resolveInspectorColumnCollapseHandoff(input: {
  readonly mode: ThreadInspectorMode | null;
  readonly previewTarget: ThreadInspectorTarget | undefined;
  readonly liveSelection?: string | null | undefined;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly hasWorkspace: boolean;
}): ThreadInspectorCollapseHandoff | null {
  const effectiveTarget = mergeInspectorLiveSelection(input.previewTarget, input.liveSelection);
  if (input.mode === "preview" && effectiveTarget !== undefined) {
    const target = effectiveTarget;
    switch (target.type) {
      case "browser":
        return {
          kind: "navigate",
          routeName: "ThreadBrowserPreview",
          params: {
            environmentId: target.environmentId,
            threadId: target.threadId,
            ...(target.tabId === undefined ? {} : { tabId: target.tabId }),
          },
        };
      case "device":
        return {
          kind: "navigate",
          routeName: "ThreadDevicePreview",
          params: {
            environmentId: target.environmentId,
            threadId: target.threadId,
            ...(target.deviceKey === undefined ? {} : { deviceKey: target.deviceKey }),
          },
        };
      case "localPreview":
        return target.url
          ? {
              kind: "navigate",
              routeName: "ThreadLocalPreview",
              params: {
                environmentId: target.environmentId,
                url: target.url,
                ...(target.artifact ? { artifact: target.artifact } : {}),
                ...(target.sessionKey ? { sessionKey: target.sessionKey } : {}),
              },
            }
          : null;
      case "linkedThread":
        return target.linked
          ? {
              kind: "navigate",
              routeName: "LinkedThread",
              params: {
                viaEnvironmentId: target.linked.viaEnvironmentId,
                environmentId: target.environmentId,
                threadId: target.threadId,
                label: target.linked.label,
                ...(target.linked.title === undefined ? {} : { title: target.linked.title }),
              },
              ...(target.fromAgents
                ? {
                    underAgents: {
                      environmentId: input.environmentId,
                      threadId: input.threadId,
                    },
                  }
                : {}),
            }
          : null;
      case "thread":
        return {
          kind: "push",
          routeName: "Thread",
          params: { environmentId: target.environmentId, threadId: target.threadId },
          ...(target.fromAgents
            ? {
                underAgents: {
                  environmentId: input.environmentId,
                  threadId: input.threadId,
                },
              }
            : {}),
        };
      case "pullRequest":
        return {
          kind: "push",
          routeName: "PullRequest",
          params: target.pullRequest,
        };
    }
  }

  if ((input.mode === "files" || input.mode === "route") && input.hasWorkspace) {
    return {
      kind: "navigate",
      routeName: "ThreadFiles",
      params: {
        environmentId: String(input.environmentId),
        threadId: String(input.threadId),
      },
    };
  }

  if (input.mode === "agents") {
    return {
      kind: "navigate",
      routeName: "ThreadAgents",
      params: {
        environmentId: input.environmentId,
        threadId: input.threadId,
      },
    };
  }

  if (input.mode === "git") {
    return {
      kind: "navigate",
      routeName: "GitOverview",
      params: {
        environmentId: String(input.environmentId),
        threadId: String(input.threadId),
      },
    };
  }

  return null;
}

/**
 * In narrow inspector panes, fold history Back into the browser options menu
 * so Close, Address, Options, and Maximize fit within the 260pt minimum column.
 */
export const BROWSER_PANE_INLINE_BACK_MIN_WIDTH = 360;

export function shouldFoldBrowserPaneBackControl(input: {
  readonly inPane: boolean;
  readonly paneWidth: number | null;
}): boolean {
  return (
    input.inPane &&
    (input.paneWidth === null || input.paneWidth < BROWSER_PANE_INLINE_BACK_MIN_WIDTH)
  );
}
