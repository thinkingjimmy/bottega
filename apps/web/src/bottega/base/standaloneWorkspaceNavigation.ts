/**
 * [INPUT]: Candidate Markdown file links, owning workspace root, single-workspace metadata/search callbacks, and pane-wide navigation controller.
 * [OUTPUT]: Workspace-bounded relative path normalizer, verified single-workspace file resolver, and shared StandaloneNavigationContext.
 * [POS]: Restricts standalone Markdown navigation (such as BaseFilePane) to verified regular files inside the owning workspace with a single pane-wide request sequence.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseProjectFilePath } from "@t3tools/contracts/bottega";
import { createContext } from "react";
import {
  pickCaseInsensitiveLinkMatch,
  pickWorkspaceLinkMatch,
  workspaceLinkLookupQuery,
} from "@t3tools/client-runtime/workspace-basename-lookup";
import {
  isHostPath,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";

export type StandaloneWorkspaceMetadataEntry = {
  readonly kind: string;
} | null;

export type StandaloneWorkspaceSearchEntry = {
  readonly path: string;
  readonly kind: "file" | "directory";
};

export type StandaloneNavigationController = {
  readonly begin: () => number;
  readonly isCurrent: (token: number) => boolean;
  readonly open: (relativePath: string, token: number) => void;
};

export const StandaloneNavigationContext = createContext<StandaloneNavigationController | null>(
  null,
);

export function standaloneWorkspaceRelativePath(
  candidatePath: string | null | undefined,
  workspaceRoot: string | undefined,
): string | null {
  if (!candidatePath || !workspaceRoot) return null;
  const candidate = isHostPath(candidatePath)
    ? workspaceRelativeFilePath(candidatePath, workspaceRoot)
    : candidatePath;
  if (!candidate || candidate === ".") return null;
  const parsed = parseProjectFilePath(candidate);
  return parsed.ok ? parsed.path : null;
}

export async function resolveStandaloneWorkspaceFile(input: {
  readonly cwd: string;
  readonly panelPath: string;
  readonly workspaceLookupPath: string | null;
  readonly canReadFilesystem: boolean;
  readonly getMetadata: (absolutePath: string) => Promise<StandaloneWorkspaceMetadataEntry>;
  readonly searchEntries: (query: string) => Promise<ReadonlyArray<StandaloneWorkspaceSearchEntry>>;
}): Promise<string | null> {
  const literal = standaloneWorkspaceRelativePath(input.panelPath, input.cwd);
  if (literal === null || !input.canReadFilesystem) return null;

  const literalEntry = await input.getMetadata(resolveWorkspaceFilePath(literal, input.cwd));
  if (literalEntry?.kind === "file") return literal;

  if (input.workspaceLookupPath === null) return null;
  const query = workspaceLinkLookupQuery(input.workspaceLookupPath, input.cwd);
  if (query === null) return null;

  const entries = await input.searchEntries(query);
  const matched =
    pickWorkspaceLinkMatch(input.workspaceLookupPath, input.cwd, entries) ??
    pickCaseInsensitiveLinkMatch(input.workspaceLookupPath, { root: input.cwd, entries }, []);
  if (matched === null) return null;

  const normalizedMatch = standaloneWorkspaceRelativePath(matched, input.cwd);
  if (normalizedMatch === null) return null;

  const matchedEntry = await input.getMetadata(
    resolveWorkspaceFilePath(normalizedMatch, input.cwd),
  );
  return matchedEntry?.kind === "file" ? normalizedMatch : null;
}
