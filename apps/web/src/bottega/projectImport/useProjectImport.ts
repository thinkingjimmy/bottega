/**
 * [INPUT]: Project scans, selection, environment permissions, and project and history commands.
 * [OUTPUT]: useProjectImport, import candidates, and the report of imported and skipped history.
 * [POS]: Shared by the project settings dialog and the first-run project step.
 * [PROTOCOL]: Update this header when making changes.
 */
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { AgentSessionProjectCandidate } from "@t3tools/contracts/agentSessions";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { CommandId, type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { msg, useGT, part, plural } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { newProjectId } from "../../lib/utils";
import {
  isNewOnboardingProject,
  onboardingProjectKey,
  partitionOnboardingProjects,
  resolveOnboardingLandingProject,
  resolveOnboardingProjectId,
} from "../../onboarding/projectImport.logic";
import type { useProjectScans } from "../../onboarding/useProjectScans";
import type { WelcomeImportSelection } from "../../onboarding/welcomeState";
import { agentSessionImport } from "../../state/agentSessions";
import { readProjects, useProjects } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { readEnvironmentScope, useEnvironmentsWithScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";

export type ImportCandidate = AgentSessionProjectCandidate & {
  readonly environmentId: EnvironmentId;
  readonly key: string;
};

/** A project whose history did not fully come in, and why. */
export interface ImportProblem {
  readonly key: string;
  readonly title: string;
  readonly path: string;
  // Threads left out, when the import got that far.
  readonly skippedThreads: number | null;
  readonly reason: string;
}

/** What an import brought in, and where setup lands afterwards. */
export interface ImportReport {
  readonly projectRef: ScopedProjectRef | undefined;
  readonly importedProjectCount: number;
  readonly importedThreadCount: number;
  readonly problems: ReadonlyArray<ImportProblem>;
}

const IMPORT_PERMISSION_MESSAGE = msg("This connection cannot import projects or thread history.");

// Keep completed projects and command IDs across retries to avoid repeating successful writes.
export function useProjectImport({
  scans,
  importSelection,
  onImportSelectionChange,
  busyRef,
  waitForLanding,
  onDone,
}: {
  readonly scans: ReturnType<typeof useProjectScans>;
  readonly importSelection: WelcomeImportSelection | null;
  readonly onImportSelectionChange: (next: WelcomeImportSelection) => void;
  readonly busyRef: { current: boolean };
  readonly waitForLanding?: (project: ScopedProjectRef) => Promise<unknown>;
  readonly onDone: (report: ImportReport) => void | Promise<void>;
}) {
  const [isImporting, setIsImporting] = useState(false);
  const writableEnvironments = useEnvironmentsWithScope(scans, AuthOrchestrationOperateScope);
  const gt = useGT();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const importThreads = useAtomCommand(agentSessionImport, { reportFailure: false });
  const problemsRef = useRef(new Map<string, ImportProblem>());
  // Per project, so a retry that skips finished projects still counts their threads.
  const importedThreadsRef = useRef(new Map<string, number>());
  const importedProjectsRef = useRef(new Map<string, ScopedProjectRef>());
  const projectsWithImportedHistoryRef = useRef(new Map<string, ScopedProjectRef>());
  const lastImportSelectionRef = useRef<ReadonlyArray<ImportCandidate>>([]);
  const projectAttemptsRef = useRef(
    new Map<string, { readonly projectId: ProjectId; readonly commandId: CommandId }>(),
  );
  const importGenerationRef = useRef(0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bumps the import generation on mount and unmount so in-flight imports drop stale results
  useEffect(() => {
    importGenerationRef.current += 1;
    return () => {
      importGenerationRef.current += 1;
    };
  }, []);

  const { available: candidates, recent: recentActive } = partitionOnboardingProjects(
    scans.flatMap((scan) =>
      (scan.data?.candidates ?? []).map((candidate) => ({
        ...candidate,
        environmentId: scan.environmentId,
        key: onboardingProjectKey(scan.environmentId, candidate.path),
      })),
    ),
  );
  // The scan can be 30 seconds old. The live project list keeps existing projects out of the default selection.
  const projects = useProjects();
  const isNewProject = isNewOnboardingProject(projects);
  const isNew = (candidate: ImportCandidate) => isNewProject(candidate.environmentId, candidate);
  const recent = recentActive.filter(isNew);
  const recentKeys = new Set(recent.map((candidate) => candidate.key));
  const knownKeys = new Set(importSelection?.knownKeys);
  const pickedKeys = new Set(importSelection?.keys);
  const selected = importSelection?.optedOut
    ? []
    : candidates.filter((candidate) =>
        knownKeys.has(candidate.key)
          ? pickedKeys.has(candidate.key)
          : recentKeys.has(candidate.key),
      );
  const selectedKeys = new Set(selected.map((candidate) => candidate.key));
  const setSelectedKeys = (keys: ReadonlySet<string>, { optedOut = false } = {}) =>
    onImportSelectionChange({
      knownKeys: candidates.map((candidate) => candidate.key),
      keys: [...keys],
      optedOut,
    });

  const canWrite = scans.every((scan) => writableEnvironments.has(scan.environmentId));
  const canImport = selected.every((candidate) =>
    writableEnvironments.has(candidate.environmentId),
  );
  const visibleImportError = canWrite && canImport ? "" : IMPORT_PERMISSION_MESSAGE;

  const importedThreadTotal = () =>
    lastImportSelectionRef.current.reduce(
      (total, { key }) => total + (importedThreadsRef.current.get(key) ?? 0),
      0,
    );

  const report = (projectRef: ScopedProjectRef | undefined): ImportReport => ({
    projectRef,
    importedProjectCount: lastImportSelectionRef.current.filter(
      ({ key }) =>
        importedProjectsRef.current.has(key) || projectsWithImportedHistoryRef.current.has(key),
    ).length,
    importedThreadCount: importedThreadTotal(),
    problems: [...problemsRef.current.values()],
  });

  const finishAfterImport = async () => {
    const projectRef = resolveOnboardingLandingProject(
      lastImportSelectionRef.current.map((candidate) => candidate.key),
      projectsWithImportedHistoryRef.current,
      importedProjectsRef.current,
    );
    setIsImporting(true);
    busyRef.current = true;
    const generation = importGenerationRef.current;
    const landing =
      projectRef && waitForLanding
        ? await waitForLanding(projectRef).then(
            () => projectRef,
            () => undefined,
          )
        : projectRef;
    if (generation !== importGenerationRef.current) return;
    busyRef.current = false;
    await onDone(report(landing));
    if (generation === importGenerationRef.current) setIsImporting(false);
  };

  const runImport = async (selection: typeof candidates) => {
    if (busyRef.current || isImporting) return;
    const hasAccess = () =>
      selection.every((candidate) =>
        readEnvironmentScope(candidate.environmentId, AuthOrchestrationOperateScope),
      );
    // The permission message shows from the session's scopes.
    const stopForDeniedAccess = () => setIsImporting(false);
    if (!hasAccess()) {
      stopForDeniedAccess();
      return;
    }
    setIsImporting(true);
    problemsRef.current.clear();
    lastImportSelectionRef.current = selection;
    const importGeneration = importGenerationRef.current;
    const importedThreads = importedThreadsRef.current;
    const importedProjects = importedProjectsRef.current;
    const projectAttempts = projectAttemptsRef.current;
    const problems = problemsRef.current;
    const failed = (candidate: ImportCandidate, cause: unknown, fallback: string) => {
      problems.set(candidate.key, {
        key: candidate.key,
        title: candidate.title,
        path: candidate.path,
        skippedThreads: null,
        reason: cause instanceof Error && cause.message ? cause.message : fallback,
      });
    };
    const refreshEnvironments = new Set<EnvironmentId>();
    // Resolves false when the run stopped early: a newer run, an unmount, or lost access.
    const importEach = async () => {
      for (const candidate of selection) {
        const { environmentId } = candidate;
        if (importGeneration !== importGenerationRef.current) return false;
        if (!hasAccess()) {
          stopForDeniedAccess();
          return false;
        }
        if (importedProjects.has(candidate.key)) continue;
        let projectId = resolveOnboardingProjectId(readProjects(), environmentId, candidate);
        if (projectId === null) {
          let attempt = projectAttempts.get(candidate.key);
          if (attempt === undefined) {
            const nextProjectId = newProjectId();
            attempt = {
              projectId: nextProjectId,
              commandId: CommandId.make(`onboarding:project:create:${nextProjectId}`),
            };
            projectAttempts.set(candidate.key, attempt);
          }
          projectId = attempt.projectId;
          const result = await createProject({
            environmentId,
            input: {
              projectId,
              commandId: attempt.commandId,
              title: candidate.title,
              workspaceRoot: candidate.path,
              createWorkspaceRootIfMissing: false,
              defaultModelSelection: null,
            },
          });
          if (importGeneration !== importGenerationRef.current) return false;
          if (result._tag !== "Success") {
            const interrupted = isAtomCommandInterrupted(result);
            if (!interrupted) {
              projectAttempts.delete(candidate.key);
            }
            refreshEnvironments.add(environmentId);
            failed(
              candidate,
              !interrupted && result._tag === "Failure" ? squashAtomCommandFailure(result) : null,
              gt`Bottega could not add this project.`,
            );
            continue;
          }
        }

        if (!hasAccess()) {
          stopForDeniedAccess();
          return false;
        }
        const threadImportResult = await importThreads({
          environmentId,
          input: { projectId, expectedWorkspaceRoot: candidate.path },
        });
        if (importGeneration !== importGenerationRef.current) return false;
        if (threadImportResult._tag === "Success") {
          importedThreads.set(
            candidate.key,
            (importedThreads.get(candidate.key) ?? 0) + threadImportResult.value.importedCount,
          );
          if (threadImportResult.value.importedCount > 0) {
            projectsWithImportedHistoryRef.current.set(
              candidate.key,
              scopeProjectRef(environmentId, projectId),
            );
          }
          const { skippedCount } = threadImportResult.value;
          if (skippedCount === 0) {
            importedProjects.set(candidate.key, scopeProjectRef(environmentId, projectId));
          } else {
            problems.set(candidate.key, {
              key: candidate.key,
              title: candidate.title,
              path: candidate.path,
              skippedThreads: skippedCount,
              reason: gt`${plural({ count: skippedCount }, { one: part`${{ count: skippedCount }} thread could not be read from the agent's history.`, other: part`${{ count: skippedCount }} threads could not be read from the agent's history.` })}`,
            });
          }
        } else {
          refreshEnvironments.add(environmentId);
          failed(
            candidate,
            threadImportResult._tag === "Failure" && !isAtomCommandInterrupted(threadImportResult)
              ? squashAtomCommandFailure(threadImportResult)
              : null,
            gt`Could not import this project's threads.`,
          );
        }
      }
      return true;
    };
    busyRef.current = true;
    const completed = await importEach().finally(() => {
      busyRef.current = false;
    });
    if (!completed) return;
    for (const scan of scans) {
      if (refreshEnvironments.has(scan.environmentId)) scan.refresh();
    }
    await finishAfterImport();
  };

  return {
    isImporting,
    canWrite,
    candidates,
    isNew,
    recent,
    selected,
    selectedKeys,
    setSelectedKeys,
    visibleImportError,
    importSelected: () => {
      // Freeze the selection before new projects start appearing in the live list.
      setSelectedKeys(selectedKeys);
      return runImport(selected);
    },
    retryImport: () => {
      const rescanned = new Map(candidates.map((candidate) => [candidate.key, candidate]));
      // A failed rescan can be empty. Retry every original target, using fresh project IDs when available.
      return runImport(
        lastImportSelectionRef.current.map(
          (candidate) => rescanned.get(candidate.key) ?? candidate,
        ),
      );
    },
    finishAfterImport,
  };
}
