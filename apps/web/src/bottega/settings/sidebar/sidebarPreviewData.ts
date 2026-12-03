/**
 * [INPUT]: SidebarProjectSortOrder and ProviderDriverKind from @t3tools/contracts, gt-react msg.
 * [OUTPUT]: Sample projects, threads, and pure sorting/status helpers for the Appearance sidebar preview.
 * [POS]: Static fixture data and pure helpers for apps/web/src/bottega/settings/sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProviderDriverKind, type SidebarProjectSortOrder } from "@t3tools/contracts";
import { msg, type Msg } from "gt-react";

export type PreviewThreadStatus = "attention" | "working" | "done";
export type PreviewProjectColor = "green" | "blue" | "amber";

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
  readonly status: PreviewThreadStatus;
  readonly title: string | Msg;
  readonly branch: string;
  readonly pr: string | null;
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
    machineNames: ["MacBook Pro", "Linux"],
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
    machine: "Linux",
    status: "attention",
    title: msg({ context: "sidebar preview sample thread" })`Fix mobile pairing sheet`,
    branch: "fix/mobile-pairing",
    pr: "#412",
    agentLabel: "Codex",
    driverKind: ProviderDriverKind.make("codex"),
    age: "14m",
  },
  {
    id: "preview-release",
    projectId: "project-rocket",
    machine: "MacBook Pro",
    status: "done",
    title: msg({ context: "sidebar preview sample thread" })`Prepare 0.9.4 release notes`,
    branch: "docs/release-094",
    pr: null,
    agentLabel: "Claude",
    driverKind: ProviderDriverKind.make("claudeAgent"),
    age: "42m",
  },
  {
    id: "preview-motion",
    projectId: "bottega-app",
    machine: "MacBook Pro",
    status: "done",
    title: msg({ context: "sidebar preview sample thread" })`Refactor sidebar layout motion`,
    branch: "feat/sidebar-motion",
    pr: "#419",
    agentLabel: "Claude",
    driverKind: ProviderDriverKind.make("claudeAgent"),
    age: "1h",
  },
  {
    id: "preview-ring",
    projectId: "project-rocket",
    machine: "MacBook Pro",
    status: "done",
    title: msg({ context: "sidebar preview sample thread" })`Review context usage ring spec`,
    branch: "design/usage-ring",
    pr: null,
    agentLabel: "OpenCode",
    driverKind: ProviderDriverKind.make("opencode"),
    age: "2h",
  },
  {
    id: "preview-diff",
    projectId: "bottega-app",
    machine: "MacBook Pro",
    status: "working",
    title: msg({ context: "sidebar preview sample thread" })`Optimize large diff virtual scroll`,
    branch: "perf/diff-scroll",
    pr: "#421",
    agentLabel: "Claude",
    driverKind: ProviderDriverKind.make("claudeAgent"),
    age: "6m",
  },
  {
    id: "preview-gesture",
    projectId: "bottega-mobile",
    machine: "Mac mini",
    status: "working",
    title: msg({ context: "sidebar preview sample thread" })`Adapt iOS swipe-back gesture`,
    branch: "mobile/nav-gesture",
    pr: "#109",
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
): PreviewThreadStatus | null {
  if (threads.some((thread) => thread.status === "attention")) return "attention";
  if (threads.some((thread) => thread.status === "working")) return "working";
  if (threads.some((thread) => thread.status === "done")) return "done";
  return null;
}
