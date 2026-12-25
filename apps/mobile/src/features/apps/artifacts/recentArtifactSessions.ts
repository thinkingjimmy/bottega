/**
 * [INPUT]: Connected host sessions, their authorized catalogs, and native tunnel navigation.
 * [OUTPUT]: Current preview identities, synchronous presentation, selection-aware dismissal, and bounded native retention.
 * [POS]: Shares loaded pages between Space, pinned items, chat cards, and the foreground preloader.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AuthOrchestrationReadScope,
  AuthPreviewOperateScope,
  AuthTerminalOperateScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { allowsPreviewTunnel } from "@t3tools/contracts/managedPolicy";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { appAtomRegistry } from "../../../state/atom-registry";
import { connectedEnvironmentIdsAtom } from "../../../state/presentation";
import { serverEnvironment } from "../../../state/server";
import { environmentSession, sessionHasScope } from "../../../state/session";
import { mobileApps } from "../mobileApps";
import { evictSpaceSplitArtifactUrl, spaceSplitSelectedKeyAtom } from "../space/spaceSplitState";
import { createRecentCards, type LocalPreviewArtifactRef } from "./artifactOpenMode.logic";
import { ARTIFACT_EDITOR_READY } from "./artifactWebViewBridge.logic";
import { retainArtifactSessions, revealArtifact } from "./previewTunnelBridge";
import {
  artifactPage,
  rememberArtifact,
  validRecentArtifacts,
  type ArtifactPage,
  type RecentArtifact,
  type RecentArtifactPreview,
} from "./recentArtifacts.logic";

export const artifactPagesAtom = Atom.make((get) => {
  const pages: ArtifactPage[] = [];
  if (!revealArtifact) return pages;
  for (const environmentId of get(connectedEnvironmentIdsAtom)) {
    const config = get(serverEnvironment.configValueAtom(environmentId));
    if (
      !config ||
      !allowsPreviewTunnel(config) ||
      !config.environment.capabilities.previewTunnelMux
    )
      continue;
    const session = get(environmentSession.sessionStateAtom(environmentId));
    if (
      !AsyncResult.isSuccess(session) ||
      !session.value.sessionId ||
      !sessionHasScope(session, AuthOrchestrationReadScope) ||
      !sessionHasScope(session, AuthPreviewOperateScope) ||
      !sessionHasScope(session, AuthTerminalOperateScope)
    )
      continue;
    const connection = Option.getOrNull(
      get(environmentSession.preparedConnectionValueAtom(environmentId)),
    );
    if (!connection?.httpAuthorization) continue;
    const list = get(mobileApps.openArtifactList({ environmentId, input: {} }));
    if (!AsyncResult.isSuccess(list)) continue;
    const preview = list.value.mobilePreview;
    if (!preview) continue;
    for (const summary of list.value.artifacts) {
      const page = artifactPage({
        environmentId,
        sessionId: session.value.sessionId,
        summary,
        origin: preview.origin,
        desktopAt: preview.desktop?.id === summary.id ? Date.parse(preview.desktop.openedAt) : 0,
      });
      if (page) pages.push(page);
    }
  }
  return pages;
}).pipe(Atom.withLabel("mobile:artifact-pages"));

export const recentArtifactsAtom = Atom.make<readonly RecentArtifact[]>([]).pipe(Atom.keepAlive);
export const visibleTunnelsAtom = Atom.make(0).pipe(Atom.keepAlive);

// Only the foreground compact workspace can accept synchronous presentations.
type Presenter = (preview: RecentArtifactPreview) => false | (() => boolean);
let presenter: Presenter | undefined;

export function registerArtifactPresenter(present: Presenter) {
  presenter = present;
  return () => {
    if (presenter === present) presenter = undefined;
  };
}

export function presentRecentArtifact(key: string, from: "pinned" | "space"): boolean {
  if (!presenter) return false;
  const page = readRecentArtifact(key);
  return !!page && !!presenter({ page, from });
}

export function presentResolvedCard(
  environmentId: EnvironmentId,
  from: LocalPreviewArtifactRef,
  url: string,
): boolean {
  if (!presenter) return false;
  const page = pageForShell(environmentId, url);
  return !!page && !!presenter({ page, from });
}

function retain(pages: readonly RecentArtifact[]) {
  const previous = appAtomRegistry.get(recentArtifactsAtom);
  if (
    pages.length === previous.length &&
    pages.every(
      (page, i) =>
        page.sessionKey === previous[i]?.sessionKey && page.preloaded === previous[i]?.preloaded,
    )
  )
    return;
  for (const entry of previous) {
    if (
      entry.key !== appAtomRegistry.get(spaceSplitSelectedKeyAtom) &&
      !pages.some((page) => page.key === entry.key)
    ) {
      evictSpaceSplitArtifactUrl(entry.key);
    }
  }
  appAtomRegistry.set(recentArtifactsAtom, pages);
  retainArtifactSessions(pages.map((page) => page.sessionKey));
}

export function reconcileArtifactSessions(pages: readonly ArtifactPage[]) {
  retain(validRecentArtifacts(appAtomRegistry.get(recentArtifactsAtom), pages));
}

export function forgetArtifactSession(page: ArtifactPage) {
  preparedScreens.delete(page.sessionKey);
  retain(
    appAtomRegistry
      .get(recentArtifactsAtom)
      .filter((entry) => entry.sessionKey !== page.sessionKey),
  );
}

export function rememberArtifactSession(page: ArtifactPage, source: "desktop" | "mobile") {
  const pages = appAtomRegistry.get(artifactPagesAtom);
  if (!pages.some((entry) => entry.sessionKey === page.sessionKey)) return;
  retain(rememberArtifact(appAtomRegistry.get(recentArtifactsAtom), page, source));
}

// Only successful, verified first-screen downloads can take the shortcut on a lighter preview.
export const preparedScreens = new Map<string, string>();

export function readRecentArtifact(key: string): ArtifactPage | undefined {
  const recent = appAtomRegistry.get(recentArtifactsAtom).find((page) => page.key === key);
  if (!recent) {
    return appAtomRegistry
      .get(artifactPagesAtom)
      .find((page) => page.key === key && preparedScreens.has(page.sessionKey));
  }
  // Re-read the live catalog even when React has not committed an eviction yet.
  return appAtomRegistry
    .get(artifactPagesAtom)
    .find((page) => page.sessionKey === recent.sessionKey);
}

function pageForShell(environmentId: EnvironmentId, url: string) {
  return appAtomRegistry
    .get(artifactPagesAtom)
    .find((page) => page.environmentId === environmentId && page.url === shellUrl(url));
}

export const recentCards = createRecentCards(
  (env, url) => pageForShell(env, url)?.sessionKey,
  (sessionKey, from) => {
    const page = appAtomRegistry
      .get(recentArtifactsAtom)
      .find((item) => item.sessionKey === sessionKey);
    if (!page || !presenter) return false;
    const dismiss = presenter({ page, from });
    if (!dismiss) return false;
    return () => {
      const wasSelected = dismiss();
      forgetArtifactSession(page);
      return wasSelected;
    };
  },
);

function shellUrl(url: string) {
  return url.split(/[?#]/, 1)[0]?.replace("http://localhost:", "http://127.0.0.1:");
}

export function useRecentArtifactView(
  environmentId: EnvironmentId,
  url: string,
  sessionKey: string | undefined,
  preload: boolean,
  parked = false,
) {
  // Freeze the identity of a mounted editor. A catalog revision must never discard an active edit.
  const [page] = useState(() =>
    !preload && sessionKey?.startsWith("artifact:") ? pageForShell(environmentId, url) : undefined,
  );
  const [warm] = useState(
    () =>
      !!page &&
      appAtomRegistry.get(recentArtifactsAtom).some((item) => item.sessionKey === page.sessionKey),
  );
  const [firstScreen, setFirstScreen] = useState(() =>
    page && !warm ? preparedScreens.get(page.sessionKey) : undefined,
  );
  const ready = useRef(warm);
  const loaded = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- never mask an editor error or an unsupported bridge with its preview
  useEffect(() => {
    if (!firstScreen) return;
    const timer = setTimeout(() => setFirstScreen(undefined), 1800);
    return () => clearTimeout(timer);
  }, [firstScreen]);
  const remember = () => {
    if (page && !parked && ready.current && loaded.current) {
      rememberArtifactSession(page, "mobile");
    }
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a user preview always takes priority over speculative work on Android's shared proxy
  useLayoutEffect(() => {
    if (preload || parked) return;
    appAtomRegistry.update(visibleTunnelsAtom, (count) => count + 1);
    return () => appAtomRegistry.update(visibleTunnelsAtom, (count) => count - 1);
  }, [preload, parked]);

  return {
    nativeKey: page?.sessionKey ?? sessionKey,
    firstScreen,
    onMessage(message: string) {
      if (!page || message !== ARTIFACT_EDITOR_READY) return;
      ready.current = true;
      setFirstScreen(undefined);
      remember();
    },
    onNavigation(next: { readonly url: string; readonly loading: boolean }) {
      if (!page || !next.url) return;
      loaded.current = !next.loading && page.url === shellUrl(next.url);
      if (page.url !== shellUrl(next.url)) {
        setFirstScreen(undefined);
        forgetArtifactSession(page);
      } else {
        remember();
      }
    },
    onFailure() {
      setFirstScreen(undefined);
      loaded.current = false;
      if (page) forgetArtifactSession(page);
    },
  };
}
