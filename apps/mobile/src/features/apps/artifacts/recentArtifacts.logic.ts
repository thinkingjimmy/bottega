/**
 * [INPUT]: Authorized host catalogs, verified loopback origins, and completed device previews.
 * [OUTPUT]: Session identities, selection and dismissal, visible and parked screens, and bounded desktop and phone preload plans.
 * [POS]: Shared cache policy for the mobile preloader and interactive artifact viewers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactSummary } from "@t3tools/contracts/bottega";
import type { LocalPreviewArtifactRef } from "./artifactOpenMode.logic";
import { spaceArtifactItemKey } from "../space/spaceScreen.logic";

export interface ArtifactPage {
  readonly environmentId: EnvironmentId;
  readonly origin: string;
  readonly summary: OpenArtifactSummary;
  readonly key: string;
  readonly sessionKey: string;
  readonly url: string;
  readonly desktopAt: number;
}

export type RecentArtifact = ArtifactPage & {
  readonly preloaded?: true;
};

export interface RecentArtifactPreview {
  readonly page: ArtifactPage;
  readonly from: "space" | "pinned" | LocalPreviewArtifactRef;
}

/** A host accepts one selection until React commits and installs its back handler. */
export function createArtifactPresenter(
  mounted: readonly RecentArtifact[],
  reveal: (preview: RecentArtifactPreview) => void,
  select: (preview: RecentArtifactPreview) => () => boolean,
) {
  let opening = false;
  return (preview: RecentArtifactPreview) => {
    if (opening) return () => false;
    if (!mounted.some((entry) => entry.sessionKey === preview.page.sessionKey)) return false;
    opening = true;
    reveal(preview);
    const dismiss = select(preview);
    return () => {
      if (!dismiss()) return false;
      opening = false;
      return true;
    };
  };
}

/** A new revision can replace the parked editor, but never an editor still on screen. */
export function artifactScreenPages(
  recent: readonly RecentArtifact[],
  active: ArtifactPage | null,
): readonly ArtifactPage[] {
  if (!active || recent.some((page) => page.sessionKey === active.sessionKey)) return recent;
  return [...recent.filter((page) => page.key !== active.key), active];
}

export function artifactPage(input: {
  readonly environmentId: EnvironmentId;
  readonly sessionId: string;
  readonly origin: string;
  readonly summary: OpenArtifactSummary;
  readonly desktopAt: number;
}): ArtifactPage | null {
  const { environmentId, sessionId, origin, summary, desktopAt } = input;
  // Automatic loads must never treat a host-provided external URL as a device address.
  if (
    !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) ||
    Number(origin.split(":")[2]) > 65535 ||
    !/^art_[0-9a-z]{10,40}$/.test(summary.id)
  )
    return null;
  const key = spaceArtifactItemKey(environmentId, summary.id);
  const url = origin + "/a/" + summary.id;
  // A signed cover may change without an edit, and a chosen cover can survive an edit.
  const sessionKey = JSON.stringify([
    key,
    sessionId,
    origin,
    summary.projectId,
    summary.threadId,
    summary.contentAt ?? summary.updatedAt,
  ]);
  return { environmentId, origin, summary, key, sessionKey, url, desktopAt };
}

export function rememberArtifact(
  current: readonly RecentArtifact[],
  page: ArtifactPage,
  source: "mobile" | "desktop",
): readonly RecentArtifact[] {
  const mobile = current.filter((item) => !item.preloaded);
  if (source === "desktop") {
    if (mobile.some((item) => item.key === page.key)) return mobile;
    return [...mobile, { ...page, preloaded: true }];
  }
  const next: RecentArtifact[] = [
    page,
    ...mobile.filter((item) => item.key !== page.key).slice(0, 1),
  ];
  const desktop = current.find((item) => item.preloaded && item.key !== page.key);
  if (desktop) next.push(desktop);
  return next;
}

function latestDesktopPage(pages: readonly ArtifactPage[]) {
  return pages.reduce<ArtifactPage | null>(
    (best, page) => (page.desktopAt > (best?.desktopAt ?? 0) ? page : best),
    null,
  );
}

export function validRecentArtifacts(
  current: readonly RecentArtifact[],
  pages: readonly ArtifactPage[],
) {
  const desktop = latestDesktopPage(pages);
  return current.filter((item) =>
    item.preloaded
      ? desktop?.sessionKey === item.sessionKey
      : pages.some((page) => page.sessionKey === item.sessionKey),
  );
}

export function planArtifactPreloads(
  pages: readonly ArtifactPage[],
  current: readonly RecentArtifact[],
) {
  const latest = latestDesktopPage(pages);
  const seen = new Set(current.filter((item) => !item.preloaded).map((item) => item.key));
  const editor = latest && !seen.has(latest.key) ? latest : null;
  if (editor) seen.add(editor.key);
  const previews = pages
    .filter((page) => !seen.has(page.key) && page.summary.openedAt)
    .sort((a, b) => Date.parse(b.summary.openedAt!) - Date.parse(a.summary.openedAt!))
    .slice(0, 5);
  return { editor, previews };
}
