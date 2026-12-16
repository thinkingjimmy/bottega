/**
 * [INPUT]: Space artifact tab preview state, stream lifecycle state, merged toolbar readiness, and navigation status.
 * [OUTPUT]: Pure predicate controlling when the seamless Space loading cover hands off to the live preview surface.
 * [POS]: Shared readiness state machine for SpaceArtifactPage across Desktop Electron webviews and Server Browser streams.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SpaceStreamLifecycleState } from "./spaceStreamReadiness.logic";

type SpacePreviewNavTag = "Idle" | "Loading" | "Success" | "LoadFailed";

interface SpaceArtifactSurfaceState {
  readonly previewTabId: string | null;
  readonly isServerStream: boolean;
  readonly serverStreamState: SpaceStreamLifecycleState;
  readonly toolbarReady: boolean;
  readonly navStatusTag: SpacePreviewNavTag;
}

/**
 * Keeps the Space loading cover over the preview until the surface has painted its merged
 * Space toolbar (or reached a confirmed failure state that restores the outer header).
 */
export function isSpaceArtifactSurfaceReady(state: SpaceArtifactSurfaceState): boolean {
  if (state.previewTabId === null) return false;
  if (state.navStatusTag === "LoadFailed") return true;
  if (state.isServerStream) {
    return state.serverStreamState === "ready" || state.serverStreamState === "stalled";
  }
  return state.toolbarReady;
}
