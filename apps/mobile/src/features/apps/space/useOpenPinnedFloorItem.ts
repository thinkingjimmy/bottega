/**
 * [INPUT]: Selected PinnedFloorCard target, Pinned floor active state, host preview policy, and workspace-root navigation.
 * [OUTPUT]: Guarded openCard action plus in-flight key and error state for the Threads pull-down Pinned second floor.
 * [POS]: Reuses retained phone previews and guarded Space actions to launch pinned tables, apps, and artifacts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { allowsPreviewTunnel } from "@t3tools/contracts/managedPolicy";
import { useGT } from "gt-react-native";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Keyboard } from "react-native";

import { useServerConfigs } from "../../../state/entities";
import type { PinnedFloorCard } from "./pinnedFloor.logic";
import {
  usePinnedFloorWorkspaceNavigation,
  type PinnedFloorNavigationLike,
} from "./pinnedFloorNavigationContext";
import {
  closeSpaceArtifactPreviewTab,
  openSpaceArtifact,
  openSpaceArtifactStreamed,
  recordSpaceItemOpened,
  showRecentSpaceArtifact,
} from "./spaceAdapter";
import { createSpaceOpenGuard, type SpaceOpenGuard } from "./spaceScreen.logic";

type ServerConfigsLike = ReturnType<typeof useServerConfigs>;

type ArtifactOpenOutcome =
  | { readonly status: "opened" }
  | { readonly status: "stale" }
  | { readonly status: "error"; readonly message: string };

async function openPinnedArtifact(params: {
  readonly target: Extract<PinnedFloorCard["target"], { readonly kind: "artifact" }>;
  readonly token: number;
  readonly guard: SpaceOpenGuard;
  readonly serverConfigs: ServerConfigsLike;
  readonly navigation: PinnedFloorNavigationLike;
  readonly fallbackError: string;
}): Promise<ArtifactOpenOutcome> {
  const { environmentId, artifact } = params.target;
  const config = params.serverConfigs.get(environmentId) ?? null;
  const tunnelAllowed = config === null || allowsPreviewTunnel(config);

  if (tunnelAllowed) {
    const opened = await openSpaceArtifact({
      environmentId,
      artifactId: artifact.artifactId,
    }).catch(() => null);
    if (!params.guard.finish(params.token)) {
      return { status: "stale" };
    }
    if (opened?.ok) {
      params.navigation.navigate("ThreadLocalPreview", {
        environmentId,
        url: opened.value.url,
        sessionKey: `artifact:${environmentId}:${artifact.artifactId}`,
        spaceArtifact: { artifact: opened.value.artifact, openedFrom: "pinned" },
      });
      return { status: "opened" };
    }
    if (artifact.url) {
      params.navigation.navigate("ThreadLocalPreview", {
        environmentId,
        url: artifact.url,
        sessionKey: `artifact:${environmentId}:${artifact.artifactId}`,
        spaceArtifact: { artifact, openedFrom: "pinned" },
      });
      return { status: "opened" };
    }
    return { status: "error", message: opened?.message ?? params.fallbackError };
  }

  recordSpaceItemOpened(artifact.key);
  const streamed = await openSpaceArtifactStreamed({
    environmentId,
    artifactId: artifact.artifactId,
  }).catch(() => null);
  if (!params.guard.finish(params.token)) {
    if (streamed?.ok) {
      closeSpaceArtifactPreviewTab({
        environmentId,
        threadId: streamed.value.threadId,
        tabId: streamed.value.tabId,
      });
    }
    return { status: "stale" };
  }
  if (streamed?.ok) {
    params.navigation.navigate("ThreadBrowserPreview", {
      environmentId: String(environmentId),
      threadId: String(streamed.value.threadId),
      tabId: streamed.value.tabId,
      spaceArtifact: { artifact, openedFrom: "pinned" },
      closeTabOnExit: true,
    });
    return { status: "opened" };
  }
  return { status: "error", message: streamed?.message ?? params.fallbackError };
}

export function useOpenPinnedFloorItem(active: boolean) {
  const gt = useGT();
  const { navigation } = usePinnedFloorWorkspaceNavigation();
  const serverConfigs = useServerConfigs();
  const openGuardRef = useRef(createSpaceOpenGuard(false));
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [previousActive, setPreviousActive] = useState(active);

  if (previousActive !== active) {
    setPreviousActive(active);
    if (!active) {
      if (openingKey !== null) setOpeningKey(null);
      if (openError !== null) setOpenError(null);
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronously tracks Pinned floor visibility so slow artifact RPCs cannot navigate after dismissal
  useLayoutEffect(() => {
    const guard = openGuardRef.current;
    guard.setActive(active);
    return () => {
      guard.setActive(false);
    };
  }, [active]);

  const openCard = useCallback(
    async (card: PinnedFloorCard) => {
      const guard = openGuardRef.current;
      Keyboard.dismiss();
      setOpenError(null);
      if (card.target.kind === "app") {
        recordSpaceItemOpened(card.key);
        guard.invalidate();
        setOpeningKey(null);
        navigation.navigate("BottegaApp", {
          environmentId: card.target.environmentId,
          projectId: card.target.projectId,
          appId: card.target.appId,
          ...(card.target.route ? { route: card.target.route } : {}),
          ...(card.target.tableId ? { tableId: card.target.tableId } : {}),
          ...(card.target.tableName ? { tableName: card.target.tableName } : {}),
          ...(card.target.projectName ? { projectName: card.target.projectName } : {}),
          ...(card.target.environmentName ? { environmentName: card.target.environmentName } : {}),
          ...(card.title ? { appName: card.title } : {}),
        });
        return;
      }

      const token = guard.begin(card.key);
      if (token === null) return;
      if (showRecentSpaceArtifact(card.target.artifact, "pinned")) {
        guard.finish(token);
        setOpeningKey(null);
        return;
      }
      setOpeningKey(card.key);
      const fallbackError = gt`Could not open artifact.`;
      const outcome = await openPinnedArtifact({
        target: card.target,
        token,
        guard,
        serverConfigs,
        navigation,
        fallbackError,
      });
      if (outcome.status === "stale") return;
      setOpeningKey((current) => (current === card.key ? null : current));
      if (outcome.status === "error") {
        setOpenError(outcome.message);
      }
    },
    [gt, navigation, serverConfigs],
  );

  const resetOpenState = useCallback(() => {
    openGuardRef.current.invalidate();
    setOpeningKey(null);
    setOpenError(null);
  }, []);

  return {
    openingKey,
    openError,
    openCard,
    resetOpenState,
  } as const;
}
