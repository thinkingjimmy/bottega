/**
 * [INPUT]: A MultiColumnCard, preview session snapshots, desktop overlays, thread turn items, and terminal labels.
 * [OUTPUT]: Localized Type / Title breadcrumb strings, category icons (including peer group thread cards across environments), and Open Artifact metadata for card headers and minimized chips.
 * [POS]: Shared display resolver for right-panel tabs, live cards, minimized chips and the Closed menu.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  threadRuntimeIsActive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import { artifactCardTitle } from "@t3tools/client-runtime/user-message";
import { ThreadId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { parseOpenArtifactLink, type OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { faviconUrlForOrigin } from "@t3tools/shared/favicon";
import { getTerminalLabel } from "@t3tools/shared/terminalLabelsCopy";
import { msg } from "gt-react";
import {
  AppWindow,
  Bot,
  BoxesIcon,
  CircleDotIcon,
  FileDiff,
  Files,
  Globe2,
  MessageCircle,
  Smartphone,
  TerminalSquare,
  WorkflowIcon,
  type LucideIcon,
} from "lucide-react";

import { artifactTypeIcons } from "~/bottega/artifacts/artifactTypeIcons";
import { getCachedOpenArtifactSeed } from "~/bottega/space/spaceArtifactSummaryCache.logic";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import type { MessageResolver } from "~/i18n/messages";
import { linkedThreadTitle } from "~/linkedThreadSurface";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
import type { RightPanelSurface } from "~/rightPanelStore";
import { useQuietThreadShell, useTimelineVisibleTurnItems } from "~/state/entities";

import { previewHostLabel, type MultiColumnCard } from "./multiColumnDeck.logic";

export interface MultiColumnArtifactInfo {
  readonly openArtifactId: string;
  readonly openArtifactType: OpenArtifactTypeId | undefined;
  readonly title: string;
}

export interface MultiColumnCardDisplay {
  readonly typeLabel: string;
  readonly title: string;
  readonly icon: LucideIcon;
  readonly artifactInfo: MultiColumnArtifactInfo | null;
  readonly previewFaviconUrl: string | null;
  readonly previewHost: string | null;
  readonly activeRunning: boolean;
}

export function artifactTabTitle(
  snapshot: PreviewSessionSnapshot,
  resolve: MessageResolver,
  fallback?: string,
) {
  const nav = snapshot.navStatus;
  return ("title" in nav && nav.title.trim()) || fallback || resolve(msg("Artifact"));
}

export function usePreviewArtifactInfo(
  hostEnvironmentId: EnvironmentId | null,
  surface: RightPanelSurface,
  snapshot: PreviewSessionSnapshot | undefined,
  resolve: MessageResolver,
) {
  const environmentId =
    (surface.kind === "preview" && surface.resourceId !== null
      ? surface.targetThreadRef?.environmentId
      : undefined) ?? hostEnvironmentId;
  return useSnapshotArtifactInfo(environmentId, snapshot, resolve);
}

export function useSnapshotArtifactInfo(
  environmentId: EnvironmentId | null,
  snapshot: PreviewSessionSnapshot | undefined,
  resolve: MessageResolver,
): MultiColumnArtifactInfo | null {
  const itemId = snapshot?.artifactItemId;
  const source =
    itemId && environmentId
      ? scopeThreadRef(environmentId, snapshot.artifactThreadId ?? ThreadId.make(snapshot.threadId))
      : null;
  const rows = useTimelineVisibleTurnItems(source);
  if (!itemId) return null;
  const nav = snapshot.navStatus;
  const linkedId = "url" in nav ? parseOpenArtifactLink(nav.url) : null;
  const notice = rows.findLast(
    ({ item }) =>
      item.type === "system_notice" && (item.id === itemId || item.openArtifactId === linkedId),
  )?.item;
  if (notice?.type === "system_notice" && notice.openArtifactId) {
    return {
      openArtifactId: notice.openArtifactId,
      openArtifactType: notice.openArtifactType,
      title: artifactTabTitle(snapshot, resolve, artifactCardTitle(notice, resolve)),
    };
  }
  if (!linkedId) return null;
  const seed = getCachedOpenArtifactSeed(environmentId, linkedId);
  return {
    openArtifactId: linkedId,
    openArtifactType: seed?.type,
    title: artifactTabTitle(snapshot, resolve, seed?.title),
  };
}

function fileBasename(relativePath: string): string {
  const slashIndex = Math.max(relativePath.lastIndexOf("/"), relativePath.lastIndexOf("\\"));
  return slashIndex >= 0 ? relativePath.slice(slashIndex + 1) : relativePath;
}

function resolvePreviewTitle(
  snapshot: PreviewSessionSnapshot | undefined,
  artifactInfo: MultiColumnArtifactInfo | null,
  resolve: MessageResolver,
): { readonly title: string; readonly host: string | null } {
  if (artifactInfo) {
    return { title: artifactInfo.title, host: null };
  }
  if (!snapshot || snapshot.navStatus._tag === "Idle") {
    return { title: resolve(msg("New tab")), host: null };
  }
  const host = previewHostLabel(snapshot.navStatus.url);
  if (snapshot.navStatus.title.trim().length > 0) {
    return { title: snapshot.navStatus.title.trim(), host };
  }
  return { title: host ?? resolve(msg("Browser")), host };
}

function resolvePreviewFaviconUrl(
  snapshot: PreviewSessionSnapshot | undefined,
  overlay: DesktopPreviewOverlay | undefined,
): string | null {
  if (overlay?.favicon?.dataUrl) return overlay.favicon.dataUrl;
  if (!snapshot || snapshot.navStatus._tag === "Idle") return null;
  return faviconUrlForOrigin(snapshot.navStatus.url);
}

export function resolveCardDisplay(input: {
  readonly card: MultiColumnCard;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly artifactInfo: MultiColumnArtifactInfo | null;
  readonly threadShell: EnvironmentThreadShell | null;
  readonly resolve: MessageResolver;
}): MultiColumnCardDisplay {
  const {
    card,
    previewSessions,
    desktopByTabId,
    terminalLabelsById,
    artifactInfo,
    threadShell,
    resolve,
  } = input;
  const { surface } = card;

  switch (surface.kind) {
    case "thread": {
      const isSubagent = card.category === "subagent";

      const running = threadShell !== null && threadRuntimeIsActive(threadShell.runtime);
      const title =
        threadShell === null
          ? isSubagent
            ? resolve(msg("Subagent"))
            : resolve(msg("New Chat"))
          : isSubagent
            ? formatSubagentDisplayTitle(threadShell.title)
            : threadShell.title.trim() || resolve(msg("New Chat"));
      return {
        typeLabel: isSubagent ? resolve(msg("Subagent")) : resolve(msg("Chat")),
        title,
        icon: isSubagent ? Bot : MessageCircle,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: running,
      };
    }
    case "linked-thread":
      return {
        typeLabel: resolve(msg("Chat")),
        title: linkedThreadTitle(surface, resolve(msg`Thread on ${{ label: surface.label }}`)),
        icon: MessageCircle,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "preview": {
      const snapshot = surface.resourceId ? previewSessions[surface.resourceId] : undefined;
      const overlay = surface.resourceId ? desktopByTabId[surface.resourceId] : undefined;
      const isArtifact = card.category === "artifact" || artifactInfo !== null;
      const { title, host } = resolvePreviewTitle(snapshot, artifactInfo, resolve);
      const artifactIcon = artifactInfo?.openArtifactType
        ? artifactTypeIcons[artifactInfo.openArtifactType]
        : BoxesIcon;
      return {
        typeLabel: isArtifact ? resolve(msg("Artifact")) : resolve(msg("Browser")),
        title,
        icon: isArtifact ? artifactIcon : Globe2,
        artifactInfo,
        previewFaviconUrl: isArtifact ? null : resolvePreviewFaviconUrl(snapshot, overlay),
        previewHost: host,
        activeRunning: false,
      };
    }
    case "app":
      return {
        typeLabel: resolve(msg("App")),
        title: surface.name,
        icon: AppWindow,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "files":
      return {
        typeLabel: resolve(msg("Files")),
        title: resolve(msg("Workspace")),
        icon: Files,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "file":
      return {
        typeLabel: resolve(msg("Files")),
        title: fileBasename(surface.relativePath),
        icon: Files,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "diff":
      return {
        typeLabel: resolve(msg("Diff")),
        title: resolve(msg("Changes")),
        icon: FileDiff,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "terminal":
      return {
        typeLabel: resolve(msg("Terminal")),
        title:
          terminalLabelsById.get(surface.activeTerminalId) ??
          getTerminalLabel(surface.activeTerminalId, resolve),
        icon: TerminalSquare,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "device":
      return {
        typeLabel: resolve(msg("Device")),
        title: surface.title ?? surface.target?.name ?? resolve(msg("Simulator")),
        icon: Smartphone,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "subagents":
      return {
        typeLabel: resolve(msg("Subagents")),
        title: resolve(msg("Overview")),
        icon: Bot,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "pull-requests":
      return {
        typeLabel: resolve(msg("Linked items")),
        title: resolve(msg("Pull requests")),
        icon: PullRequestGlyph.link,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "pull-request":
      return {
        typeLabel: resolve(msg("Pull request")),
        title: `#${surface.number}`,
        icon: PullRequestGlyph.pullRequest,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "issue":
      return {
        typeLabel: resolve(msg("Issue")),
        title: /^\d+$/.test(surface.key) ? `#${surface.key}` : surface.key,
        icon: CircleDotIcon,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
    case "workflow-run":
      return {
        typeLabel: resolve(msg("Workflow")),
        title: surface.title,
        icon: WorkflowIcon,
        artifactInfo: null,
        previewFaviconUrl: null,
        previewHost: null,
        activeRunning: false,
      };
  }
}

export function resolveContainerChildLabel(
  surface: RightPanelSurface,
  terminalLabelsById: ReadonlyMap<string, string>,
  resolve: MessageResolver,
): string {
  switch (surface.kind) {
    case "files":
      return resolve(msg("Workspace"));
    case "file":
      return fileBasename(surface.relativePath);
    case "diff":
      return resolve(msg("Changes"));
    case "terminal":
      return (
        terminalLabelsById.get(surface.activeTerminalId) ??
        getTerminalLabel(surface.activeTerminalId, resolve)
      );
    case "pull-requests":
      return resolve(msg("Pull requests"));
    case "pull-request":
      return `#${surface.number}`;
    case "issue":
      return /^\d+$/.test(surface.key) ? `#${surface.key}` : surface.key;
    case "subagents":
      return resolve(msg("Overview"));
    default:
      return surface.id;
  }
}

export function useCardArtifactInfo(
  threadRef: ScopedThreadRef,
  card: MultiColumnCard,
  previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>,
  resolve: MessageResolver,
): MultiColumnArtifactInfo | null {
  const snapshot =
    card.surface.kind === "preview" && card.surface.resourceId
      ? previewSessions[card.surface.resourceId]
      : undefined;
  return usePreviewArtifactInfo(threadRef.environmentId, card.surface, snapshot, resolve);
}

export function useCardThreadShell(
  environmentId: EnvironmentId,
  card: MultiColumnCard,
): EnvironmentThreadShell | null {
  const ref =
    card.surface.kind === "thread"
      ? scopeThreadRef(card.surface.environmentId ?? environmentId, card.surface.threadId)
      : null;
  return useQuietThreadShell(ref);
}
