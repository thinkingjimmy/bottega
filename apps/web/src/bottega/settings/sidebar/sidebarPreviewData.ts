/**
 * [INPUT]: SidebarProjectSortOrder and ProviderDriverKind from @t3tools/contracts, gt-react msg.
 * [OUTPUT]: Sample projects, lane-rich threads, and pure sorting/status helpers for the Appearance sidebar preview.
 * [POS]: Static fixture data and pure helpers for apps/web/src/bottega/settings/sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProviderDriverKind, type SidebarProjectSortOrder } from "@t3tools/contracts";
import { msg } from "gt-react";

export type PreviewThreadStatus = "attention" | "working" | "done" | "idle";
export type PreviewProjectColor = "green" | "blue" | "amber";
export type PreviewPullRequestState = "open" | "merged" | "draft";

export interface SidebarPreviewProject {
  readonly id: string;
  readonly name: string;
  readonly initials: string;
  readonly color: PreviewProjectColor;
  readonly machines: number;
  readonly machineNames: readonly string[];
  readonly updatedRank: number;
  readonly createdRank: number;
  readonly manualRank: number;
}

export interface SidebarPreviewThread {
  readonly id: string;
  readonly projectId: string;
  readonly machine: string;
  readonly remote: boolean;
  readonly status: PreviewThreadStatus;
  readonly pinned?: boolean;
  readonly title: string;
  readonly branch: string | null;
  readonly pr: string | null;
  readonly prState?: PreviewPullRequestState;
  readonly terminals: number;
  readonly subagents: number;
  readonly issues: number;
  readonly agentLabel: string;
  readonly driverKind: ProviderDriverKind;
  readonly age: string;
}

export const SIDEBAR_PREVIEW_PROJECTS: readonly SidebarPreviewProject[] = [
  {
    id: "bottega-app",
    name: "bottega-app",
    initials: "BA",
    color: "green",
    machines: 2,
    machineNames: ["MacBook Pro", "Studio Mac"],
    updatedRank: 1,
    createdRank: 1,
    manualRank: 1,
  },
  {
    id: "project-rocket",
    name: "project-rocket",
    initials: "PR",
    color: "blue",
    machines: 1,
    machineNames: ["MacBook Pro"],
    updatedRank: 2,
    createdRank: 3,
    manualRank: 2,
  },
  {
    id: "bottega-mobile",
    name: "bottega-mobile",
    initials: "BM",
    color: "amber",
    machines: 2,
    machineNames: ["MacBook Pro", "Mac mini"],
    updatedRank: 3,
    createdRank: 2,
    manualRank: 3,
  },
];

export const SIDEBAR_PREVIEW_THREADS: readonly SidebarPreviewThread[] = [
  {
    id: "preview-pairing",
    projectId: "bottega-app",
    machine: "Studio Mac",
    remote: true,
    status: "attention",
    pinned: true,
    title: msg("Fix mobile pairing sheet", { $context: "sidebar preview sample thread" }),
    branch: "fix/mobile-pairing",
    pr: "#412",
    prState: "open",
    terminals: 1,
    subagents: 0,
    issues: 2,
    agentLabel: "Codex",
    driverKind: ProviderDriverKind.make("codex"),
    age: "14m",
  },
  {
    id: "preview-motion",
    projectId: "bottega-app",
    machine: "MacBook Pro",
    remote: false,
    status: "done",
    title: msg("Refactor sidebar layout motion and track collapse timing in split view", {
      $context: "sidebar preview sample thread, deliberately long",
    }),
    branch: "feat/sidebar-motion",
    pr: "#419",
    prState: "merged",
    terminals: 0,
    subagents: 0,
    issues: 1,
    agentLabel: "Claude",
    driverKind: ProviderDriverKind.make("claudeAgent"),
    age: "1h",
  },
  {
    id: "preview-ring",
    projectId: "project-rocket",
    machine: "MacBook Pro",
    remote: false,
    status: "done",
    title: msg("Review context usage ring spec", { $context: "sidebar preview sample thread" }),
    branch: "design/usage-ring",
    pr: null,
    terminals: 1,
    subagents: 0,
    issues: 0,
    agentLabel: "OpenCode",
    driverKind: ProviderDriverKind.make("opencode"),
    age: "2h",
  },
  {
    id: "preview-release",
    projectId: "project-rocket",
    machine: "MacBook Pro",
    remote: false,
    status: "idle",
    title: msg("Quick note on release copy", { $context: "sidebar preview sample thread" }),
    branch: null,
    pr: null,
    terminals: 0,
    subagents: 0,
    issues: 0,
    agentLabel: "Claude",
    driverKind: ProviderDriverKind.make("claudeAgent"),
    age: "2d",
  },
  {
    id: "preview-diff",
    projectId: "bottega-app",
    machine: "Studio Mac",
    remote: true,
    status: "working",
    title: msg("Optimize large diff virtual scroll", { $context: "sidebar preview sample thread" }),
    branch: "perf/diff-scroll",
    pr: "#421",
    prState: "draft",
    terminals: 0,
    subagents: 2,
    issues: 0,
    agentLabel: "Claude",
    driverKind: ProviderDriverKind.make("claudeAgent"),
    age: "6m",
  },
  {
    id: "preview-gesture",
    projectId: "bottega-mobile",
    machine: "Mac mini",
    remote: true,
    status: "working",
    title: msg("Adapt iOS swipe-back gesture", { $context: "sidebar preview sample thread" }),
    branch: "mobile/nav-gesture",
    pr: "#109",
    prState: "open",
    terminals: 1,
    subagents: 0,
    issues: 1,
    agentLabel: "Codex",
    driverKind: ProviderDriverKind.make("codex"),
    age: "1h",
  },
];

export function sortPreviewProjects(
  projects: readonly SidebarPreviewProject[],
  order: SidebarProjectSortOrder,
): SidebarPreviewProject[] {
  const list = [...projects];
  if (order === "created_at") {
    return list.sort((a, b) => a.createdRank - b.createdRank);
  }
  if (order === "manual") {
    return list.sort((a, b) => a.manualRank - b.manualRank);
  }
  return list.sort((a, b) => a.updatedRank - b.updatedRank);
}

export function resolvePreviewFolderDot(
  threads: readonly SidebarPreviewThread[],
): Exclude<PreviewThreadStatus, "idle"> | null {
  if (threads.some((thread) => thread.status === "attention")) return "attention";
  if (threads.some((thread) => thread.status === "working")) return "working";
  if (threads.some((thread) => thread.status === "done")) return "done";
  return null;
}
