/**
 * [INPUT]: Workspace-root React Navigation instance and route stack outside StandaloneStack.
 * [OUTPUT]: Context provider and hook exposing workspace-root navigation and overlay visibility across NavigationIndependentTree.
 * [POS]: Lets iPadOS 18–25 fallback split sidebars open BottegaApp/preview routes and hide the Pinned floor behind workspace overlays.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation, useNavigationState, type NavigationProp } from "@react-navigation/native";
import { createContext, use, useMemo, type ReactNode } from "react";

import { workspaceRoutesOf } from "../../layout/workspace-overlay-routes";

export type PinnedFloorNavigationLike = Pick<
  NavigationProp<ReactNavigation.RootParamList>,
  "navigate"
>;

interface PinnedFloorWorkspaceNavigationValue {
  readonly navigation: PinnedFloorNavigationLike;
  readonly hasWorkspaceOverlay: boolean;
}

export const RetainedPreviewVisible = createContext(false);

const PinnedFloorWorkspaceNavigationContext =
  createContext<PinnedFloorWorkspaceNavigationValue | null>(null);

function readHasWorkspaceOverlay(
  state:
    | {
        readonly index: number;
        readonly routes: ReadonlyArray<{ readonly name: string }>;
      }
    | undefined,
): boolean {
  if (!state) return false;
  return workspaceRoutesOf(state.routes.slice(0, state.index + 1)).overlays.length > 0;
}

/**
 * Captures the workspace root navigator and overlay state before a split sidebar enters
 * `StandaloneStack` (`NavigationIndependentTree`), where inner navigation hooks only see the
 * standalone sidebar header stack.
 */
export function PinnedFloorWorkspaceNavigationProvider(props: { readonly children: ReactNode }) {
  const navigation = useNavigation();
  const hasWorkspaceOverlay = useNavigationState(readHasWorkspaceOverlay);
  const value = useMemo<PinnedFloorWorkspaceNavigationValue>(
    () => ({ navigation, hasWorkspaceOverlay }),
    [hasWorkspaceOverlay, navigation],
  );
  return (
    <PinnedFloorWorkspaceNavigationContext value={value}>
      {props.children}
    </PinnedFloorWorkspaceNavigationContext>
  );
}

export function usePinnedFloorWorkspaceNavigation(): PinnedFloorWorkspaceNavigationValue {
  const inherited = use(PinnedFloorWorkspaceNavigationContext);
  const localNavigation = useNavigation();
  const localHasWorkspaceOverlay = useNavigationState(readHasWorkspaceOverlay);
  const retainedPreview = use(RetainedPreviewVisible);
  return {
    navigation: inherited?.navigation ?? localNavigation,
    hasWorkspaceOverlay:
      retainedPreview || (inherited?.hasWorkspaceOverlay ?? localHasWorkspaceOverlay),
  };
}
