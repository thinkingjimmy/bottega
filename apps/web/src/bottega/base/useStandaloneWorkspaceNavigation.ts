/**
 * [INPUT]: Standalone preview state (cwd, environmentId, document scope key, onOpenFile) and workspace metadata/search query runners.
 * [OUTPUT]: useStandaloneWorkspaceNavigation hook encapsulating workspace-bounded lookup, host-action gating, and pane-wide cancellation.
 * [POS]: Keeps standalone Markdown navigation and cancellation logic out of inherited ChatMarkdown.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthFilesystemReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { WORKSPACE_BASENAME_LOOKUP_LIMIT } from "@t3tools/client-runtime/workspace-basename-lookup";
import { use, useLayoutEffect, useRef } from "react";
import type { MarkdownFileLinkMeta } from "~/markdown-links";
import { filesystemEnvironment } from "~/state/filesystem";
import { projectEnvironment } from "~/state/projects";
import { readEnvironmentScope } from "~/state/session";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import {
  resolveStandaloneWorkspaceFile,
  StandaloneNavigationContext,
  standaloneWorkspaceRelativePath,
} from "./standaloneWorkspaceNavigation";

export function useStandaloneWorkspaceNavigation(input: {
  readonly active: boolean;
  readonly cwd: string | undefined;
  readonly environmentId: EnvironmentId | null;
  readonly scopeKey: string;
  readonly onOpenFile: ((relativePath: string) => void) | undefined;
}) {
  const { active, cwd, environmentId, scopeKey, onOpenFile } = input;
  const paneNavigation = use(StandaloneNavigationContext);
  const localRequestIdRef = useRef(0);
  const activeScopeRef = useRef<string | null>(null);
  const searchProjectEntries = useAtomQueryRunner(projectEnvironment.searchEntries, {
    reportFailure: false,
  });
  const getFilesystemMetadata = useAtomQueryRunner(filesystemEnvironment.getMetadata, {
    reportFailure: false,
    refresh: true,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Track active document scope and cancel pending standalone link lookups on unmount or switch.
  useLayoutEffect(() => {
    activeScopeRef.current = scopeKey;
    return () => {
      activeScopeRef.current = null;
      localRequestIdRef.current += 1;
    };
  }, [scopeKey]);

  const openFile = onOpenFile
    ? (candidatePath: string) => {
        const normalized = standaloneWorkspaceRelativePath(candidatePath, cwd);
        if (normalized !== null) onOpenFile(normalized);
      }
    : undefined;

  const resolveMatch = (
    fileLinkMeta: MarkdownFileLinkMeta,
    panelPath: string,
  ): Promise<string | null> => {
    if (!cwd || environmentId === null) return Promise.resolve(null);
    return resolveStandaloneWorkspaceFile({
      cwd,
      panelPath,
      workspaceLookupPath: fileLinkMeta.workspaceLookupPath,
      canReadFilesystem: readEnvironmentScope(environmentId, AuthFilesystemReadScope),
      getMetadata: async (path) => {
        const metadata = await getFilesystemMetadata({
          environmentId,
          input: { paths: [path] },
        });
        return metadata._tag === "Success" ? (metadata.value.entries[0] ?? null) : null;
      },
      searchEntries: async (query) => {
        const result = await searchProjectEntries({
          environmentId,
          input: {
            cwd,
            query,
            limit: WORKSPACE_BASENAME_LOOKUP_LIMIT,
            kind: "file",
          },
        });
        return result._tag === "Success" ? result.value.entries : [];
      },
    });
  };

  const openInPanel = (fileLinkMeta: MarkdownFileLinkMeta, panelPath: string) => {
    if ((!onOpenFile && !paneNavigation) || !cwd || environmentId === null) return;
    const token = paneNavigation ? paneNavigation.begin() : ++localRequestIdRef.current;
    const requestScope = scopeKey;
    void resolveMatch(fileLinkMeta, panelPath).then((resolvedPath) => {
      if (resolvedPath === null) return;
      if (paneNavigation) {
        if (paneNavigation.isCurrent(token)) {
          paneNavigation.open(resolvedPath, token);
        }
        return;
      }
      if (localRequestIdRef.current === token && activeScopeRef.current === requestScope) {
        onOpenFile?.(resolvedPath);
      }
    });
  };

  const restricted = active && onOpenFile !== undefined;

  const linkAccess = (fileLinkMeta: MarkdownFileLinkMeta, defaultPanelPath: string | null) => {
    if (!restricted) {
      return {
        panelPath: defaultPanelPath,
        allowed: true,
        findWorkspaceMatch: (fallback: () => Promise<string | null>) => fallback(),
      };
    }
    const panelPath = standaloneWorkspaceRelativePath(fileLinkMeta.workspaceRelativePath, cwd);
    return {
      panelPath,
      allowed: panelPath !== null,
      findWorkspaceMatch: () =>
        panelPath !== null ? resolveMatch(fileLinkMeta, panelPath) : Promise.resolve(null),
    };
  };

  return {
    openFile,
    openInPanel,
    linkAccess,
  };
}
