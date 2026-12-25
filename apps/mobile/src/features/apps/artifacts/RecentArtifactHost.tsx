/**
 * [INPUT]: Root workspace routes, authenticated recent editors, and full-screen open requests.
 * [OUTPUT]: Native first-frame presentation and selection-scoped dismissal over the source route.
 * [POS]: Keeps warm phone opens out of the native modal stack and leaves split views to the inspector.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  NavigationRouteContext,
  useNavigation,
  type NavigationState,
} from "@react-navigation/native";
import { requireNativeView } from "expo";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BackHandler, Keyboard, StyleSheet, View, type ViewProps } from "react-native";
import { isDuoDevice } from "../../../lib/device-type";
import { useDeviceType } from "../../../native/native-layout-metrics";
import { LocalPreviewScreen } from "../../browser/LocalPreviewRouteScreen";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { isWorkspaceOverlayRoute } from "../../layout/workspace-overlay-routes";
import { RetainedPreviewVisible } from "../space/pinnedFloorNavigationContext";
import { mapOpenArtifactSummary } from "../space/spaceScreen.logic";
import { deferArtifactVisit } from "../space/spaceAdapter";
import { artifactPreviewSessionKey } from "./artifactOpenMode.logic";
import { revealArtifact } from "./previewTunnelBridge";
import {
  artifactScreenPages,
  createArtifactPresenter,
  type ArtifactPage,
  type RecentArtifactPreview,
} from "./recentArtifacts.logic";
import { recentArtifactsAtom, registerArtifactPresenter } from "./recentArtifactSessions";

type Selection = RecentArtifactPreview & { readonly routeKey: string };

const NativeSurface = revealArtifact
  ? requireNativeView<ViewProps & { readonly active: boolean; readonly routeKey: string }>(
      "T3PreviewTunnel",
      "ArtifactSurface",
    )
  : null;

// Only show a parked toolbar if it still belongs to the same route and collaboration context.
function surfaceKey(routeKey: string, from: RecentArtifactPreview["from"]) {
  return typeof from === "string"
    ? routeKey
    : JSON.stringify([routeKey, from.panelThreadId, from.artifactThreadId, from.artifactItemId]);
}

export function RecentArtifactHost({
  state,
  children,
}: {
  readonly state: NavigationState;
  readonly children: ReactNode;
}) {
  const { layout } = useAdaptiveWorkspaceLayout();
  const device = useDeviceType();
  const compact = !layout.usesSplitView && !isDuoDevice(device);
  const recent = useAtomValue(recentArtifactsAtom);
  const route = state.routes[state.index]!;
  const [selected, select] = useState<Selection | null>(null);
  const active = selected?.routeKey === route.key ? selected : null;
  // Resolution can arrive before React commits the open, or after the user leaves.
  const presented = useRef<Selection | null>(null);
  const close = useCallback(() => {
    presented.current = null;
    Keyboard.dismiss();
    select(null);
  }, []);

  // A pushed owner chat can cover the preview. Returning to the same route restores it.
  if (
    selected &&
    !active &&
    (!state.routes.some((entry) => entry.key === selected.routeKey) ||
      !recent.some((item) => item.sessionKey === selected.page.sessionKey))
  ) {
    select(null);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pair the imperative open command with the mounted workspace and its hardware back handler
  useLayoutEffect(() => {
    if (active) {
      presented.current = active;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        close();
        return true;
      });
      return () => {
        presented.current = null;
        subscription.remove();
      };
    }
    if (!compact || isWorkspaceOverlayRoute(route.name)) return;
    const unregister = registerArtifactPresenter(
      createArtifactPresenter(
        recent,
        ({ page, from }) => revealArtifact?.(page.sessionKey, surfaceKey(route.key, from)),
        ({ page, from }) => {
          const selection = { page, from, routeKey: route.key };
          presented.current = selection;
          select(selection);
          return () => {
            if (presented.current !== selection) return false;
            presented.current = null;
            select(null);
            return true;
          };
        },
      ),
    );
    return () => {
      presented.current = null;
      unregister();
    };
  }, [active, close, compact, recent, route.key, route.name]);

  const pages = artifactScreenPages(compact ? recent : [], active?.page ?? null);
  return (
    <>
      <View
        style={active ? styles.covered : styles.workspace}
        collapsable={false}
        pointerEvents={active ? "none" : "auto"}
        importantForAccessibility={active ? "no-hide-descendants" : "auto"}
        accessibilityElementsHidden={!!active}
      >
        <RetainedPreviewVisible value={!!active}>{children}</RetainedPreviewVisible>
      </View>
      <NavigationRouteContext value={route}>
        {pages.map((page) => (
          <RetainedPreview
            key={page.sessionKey}
            page={page}
            active={active?.page.sessionKey === page.sessionKey ? active : null}
            routeKey={route.key}
            close={close}
          />
        ))}
      </NavigationRouteContext>
    </>
  );
}

function RetainedPreview({
  page,
  active,
  routeKey,
  close,
}: {
  readonly page: ArtifactPage;
  readonly active: Selection | null;
  readonly routeKey: string;
  readonly close: () => void;
}) {
  const navigation = useNavigation();
  const recorded = useRef<Selection | null>(null);
  const [parkedFrom, setParkedFrom] = useState<RecentArtifactPreview["from"]>("space");
  const from = active?.from ?? parkedFrom;
  if (from !== parkedFrom) setParkedFrom(from);
  const visible = active !== null;
  const { environmentId } = page;
  const editor = (
    <LocalPreviewScreen
      environmentId={environmentId}
      url={page.url}
      parked={!visible}
      onPresented={() => {
        if (!visible || typeof from !== "string" || recorded.current === active) return;
        recorded.current = active;
        deferArtifactVisit(active.page);
      }}
      {...(typeof from === "string"
        ? {
            sessionKey: page.key,
            spaceArtifact: {
              openedFrom: from,
              artifact: {
                ...mapOpenArtifactSummary(environmentId, page.summary),
                url: page.url,
              },
            },
          }
        : { sessionKey: artifactPreviewSessionKey(environmentId, from), artifact: from })}
      onClose={close}
      onOpenBrowserTab={(tab) => {
        close();
        navigation.navigate("ThreadBrowserPreview", { environmentId, ...tab });
      }}
      onSelectLocalPreview={(target) => {
        close();
        navigation.navigate("ThreadLocalPreview", { environmentId, ...target });
      }}
    />
  );

  if (!NativeSurface) return null;
  return (
    <NativeSurface
      style={styles.visible}
      active={visible}
      routeKey={surfaceKey(routeKey, from)}
      accessibilityViewIsModal={visible}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
    >
      {editor}
    </NativeSurface>
  );
}

const styles = StyleSheet.create({
  workspace: { flex: 1 },
  covered: { flex: 1, opacity: 0 },
  visible: { ...StyleSheet.absoluteFill, zIndex: 1 },
});
