/**
 * [INPUT]: Active ProjectMoveDialogRequest, connected environments, Connect same-account scope, live preflight/status RPCs, and local thread shells.
 * [OUTPUT]: ProjectMoveDialog container orchestrating Step 1 confirm, Step 2 No Git / blockers, and 3-stage progress views.
 * [POS]: Rendered inside ProjectMoveHost whenever the user initiates or inspects a project move from any desktop/web entry point.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  EnvironmentId,
  type ProjectMovePreflightResult,
} from "@t3tools/contracts";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useConnectSameAccountScope } from "~/bottega/connect/ThreadHandoffConnectLink";
import { useQuietThreadShells } from "~/state/entities";
import {
  useEnvironments,
  usePrimaryEnvironmentId,
  useRetainedRelayEnvironments,
} from "~/state/environments";
import { peerLinkEnvironment } from "~/state/peerLinks";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentsWithScope } from "~/state/session";
import { shellEnvironment } from "~/state/shell";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";

import {
  classifyPreflightStep2,
  isActiveMovePhase,
  isRecoveryLockedPhase,
  projectMoveScopeKey,
  resolveProjectMoveTargets,
  type ClassifiedPreflightStep2,
  type ProjectMoveTargetCandidate,
} from "./projectMove.logic";
import {
  ProjectMoveConfirmDialog,
  ProjectMoveProgressDialog,
  ProjectMoveStep2Dialog,
} from "./ProjectMoveDialogView";
import { projectMoveCancel, projectMovePreflight, projectMoveStart } from "./projectMoveRpc";
import {
  type ProjectMoveDialogRequest,
  useProjectMoveStatus,
  useProjectMoveStore,
} from "./projectMoveStore";

type DialogStep = "confirm" | "step2" | "progress";

function useProjectMoveTargetList(sourceEnvironmentId: EnvironmentId) {
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const writableEnvironmentIds = useEnvironmentsWithScope(
    environments,
    AuthOrchestrationOperateScope,
  );
  const connectScope = useConnectSameAccountScope();
  const retainedRelayEnvs = useRetainedRelayEnvironments();
  const sourcePeerLinks = useEnvironmentQuery(
    peerLinkEnvironment.list({ environmentId: sourceEnvironmentId, input: {} }),
  );

  const sameAccountEnvironmentIds = new Set<EnvironmentId>();
  if (connectScope.primarySameAccountId != null) {
    sameAccountEnvironmentIds.add(connectScope.primarySameAccountId);
  }
  for (const id of connectScope.connect.keys()) {
    sameAccountEnvironmentIds.add(EnvironmentId.make(id));
  }

  const discoveredConnectMachines = [...retainedRelayEnvs.values()].map((env) => ({
    environmentId: env.environment.environmentId,
    label: env.environment.label,
    online: env.availability === "online",
  }));

  return resolveProjectMoveTargets({
    sourceEnvironmentId,
    primaryEnvironmentId,
    environments,
    writableEnvironmentIds,
    sameAccountEnvironmentIds:
      sameAccountEnvironmentIds.size > 0 ? sameAccountEnvironmentIds : null,
    discoveredConnectMachines,
    sourcePeerLinks: sourcePeerLinks.data?.links,
  });
}

export function ProjectMoveDialog({
  request,
  onClose,
}: {
  readonly request: ProjectMoveDialogRequest;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  const sourceEnv = environments.find((env) => env.environmentId === request.sourceEnvironmentId);
  const sourceLabel = sourceEnv?.label ?? request.sourceEnvironmentId;

  const targets = useProjectMoveTargetList(request.sourceEnvironmentId);
  const selectableTargets = targets.filter((target) => target.selectable);

  const activeMove = useProjectMoveStatus(request.sourceEnvironmentId, request.projectId);
  const initiatedMoveById = useProjectMoveStore((state) => state.initiatedMoveById);
  const recordInitiatedMove = useProjectMoveStore((state) => state.recordInitiatedMove);

  const runPreflight = useAtomCommand(projectMovePreflight, { reportFailure: false });
  const runStart = useAtomCommand(projectMoveStart, { reportFailure: false });
  const runCancel = useAtomCommand(projectMoveCancel, { reportFailure: false });
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });
  const canOpenFolder = useAtomValue(
    shellEnvironment.openInEditor.permissionAtom(request.sourceEnvironmentId),
  );

  const [selectedTargetId, setSelectedTargetId] = useState<EnvironmentId | null>(() => {
    if (
      request.initialTargetEnvironmentId &&
      selectableTargets.some((t) => t.environmentId === request.initialTargetEnvironmentId)
    ) {
      return request.initialTargetEnvironmentId;
    }
    return selectableTargets[0]?.environmentId ?? null;
  });

  // Keep a valid selectable default selected when target list arrives asynchronously.
  const effectiveTargetId =
    selectedTargetId && selectableTargets.some((t) => t.environmentId === selectedTargetId)
      ? selectedTargetId
      : (selectableTargets[0]?.environmentId ?? null);
  const selectedTarget =
    selectableTargets.find((target) => target.environmentId === effectiveTargetId) ?? null;

  const [step, setStep] = useState<DialogStep>(() =>
    request.initialMode === "progress" ||
    (activeMove !== null && isActiveMovePhase(activeMove.phase))
      ? "progress"
      : "confirm",
  );
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [gitChoice, setGitChoice] = useState<"install" | "strip">("install");
  const [preflightState, setPreflightState] = useState<{
    readonly targetId: EnvironmentId | null;
    readonly data: ProjectMovePreflightResult | null;
    readonly error: string | null;
  }>({ targetId: null, data: null, error: null });
  const [step2Info, setStep2Info] = useState<ClassifiedPreflightStep2 | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const preflightSeqRef = useRef(0);

  const preflight = preflightState.targetId === effectiveTargetId ? preflightState.data : null;
  const preflightError =
    preflightState.targetId === effectiveTargetId ? preflightState.error : null;
  const preflightLoading =
    step !== "progress" &&
    effectiveTargetId !== null &&
    preflightState.targetId !== effectiveTargetId;

  const fetchPreflight = useEffectEvent(
    (
      targetEnvironmentId: EnvironmentId,
      stripGit = false,
    ): Promise<ProjectMovePreflightResult | null> => {
      const seq = ++preflightSeqRef.current;
      return runPreflight({
        environmentId: request.sourceEnvironmentId,
        input: {
          projectId: request.projectId,
          targetEnvironmentId,
          ...(stripGit ? { stripGit: true } : {}),
        },
      }).then((result) => {
        if (seq !== preflightSeqRef.current) return null;
        if (result._tag === "Failure") {
          if (isAtomCommandInterrupted(result)) return null;
          const failure = squashAtomCommandFailure(result);
          setPreflightState({
            targetId: targetEnvironmentId,
            data: null,
            error:
              failure instanceof Error
                ? failure.message
                : gt`Could not check transfer readiness right now.`,
          });
          return null;
        }
        setPreflightState({
          targetId: targetEnvironmentId,
          data: result.value,
          error: null,
        });
        if (result.value.activeMove && isActiveMovePhase(result.value.activeMove.phase)) {
          setStep("progress");
        }
        return result.value;
      });
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches preflight summary whenever the user switches target computer in Step 1
  useEffect(() => {
    if (step === "progress" || effectiveTargetId === null) return;
    void fetchPreflight(effectiveTargetId);
  }, [effectiveTargetId, step]);

  const displayedMove = activeMove ?? preflight?.activeMove ?? null;
  const effectiveStep: DialogStep =
    displayedMove !== null && isActiveMovePhase(displayedMove.phase) ? "progress" : step;

  const connectRoute = isHidden("environments-page")
    ? ("/settings/access" as const)
    : ("/settings/connections" as const);

  const openConnectSettings = () => {
    onClose();
    void navigate({ to: connectRoute });
  };

  const handleOpenSourceFolder = () => {
    void openInEditor({
      environmentId: request.sourceEnvironmentId,
      input: { cwd: request.workspaceRoot, editor: "file-manager" },
    });
  };

  const startMove = (target: ProjectMoveTargetCandidate, stripGit: boolean) => {
    if (submitting) return;
    setSubmitting(true);
    setActionError(null);
    const execute = async () => {
      const latest =
        !stripGit && preflight && preflight.targetEnvironmentId === target.environmentId
          ? preflight
          : await fetchPreflight(target.environmentId, stripGit);
      if (!latest) return;

      if (latest.activeMove && isActiveMovePhase(latest.activeMove.phase)) {
        setStep("progress");
        return;
      }

      const classified = classifyPreflightStep2(latest);
      if (classified !== null) {
        setStep2Info(classified);
        setGitChoice("install");
        setStep("step2");
        return;
      }

      const result = await runStart({
        environmentId: request.sourceEnvironmentId,
        input: {
          projectId: request.projectId,
          targetEnvironmentId: target.environmentId,
          ...(stripGit ? { stripGit: true } : {}),
          preflightFingerprint: latest.preflightFingerprint,
        },
      });
      if (result._tag === "Failure") {
        if (isAtomCommandInterrupted(result)) return;
        const failure = squashAtomCommandFailure(result);
        const refreshed = await fetchPreflight(target.environmentId, stripGit);
        if (refreshed) {
          const nextStep2 = classifyPreflightStep2(refreshed);
          if (nextStep2 !== null) {
            setStep2Info(nextStep2);
            setStep("step2");
            return;
          }
        }
        setActionError(
          failure instanceof Error ? failure.message : gt`Could not start moving this project.`,
        );
        return;
      }

      recordInitiatedMove(result.value.moveId, request.sourceEnvironmentId, request.projectId);
      useProjectMoveStore.getState().applyStreamEvent(request.sourceEnvironmentId, {
        kind: "status",
        status: result.value,
      });
      setStep("progress");
    };
    void execute().finally(() => {
      setSubmitting(false);
    });
  };

  const handleRecheckStep2 = async () => {
    if (!selectedTarget) return;
    setActionError(null);
    setPreflightState({ targetId: null, data: null, error: null });
    const latest = await fetchPreflight(selectedTarget.environmentId, false);
    if (!latest) return;
    const classified = classifyPreflightStep2(latest);
    if (classified === null) {
      setStep2Info(null);
      setStep("confirm");
    } else {
      setStep2Info(classified);
    }
  };

  const handleCancelMove = async () => {
    if (!displayedMove || cancelling) return;
    setCancelling(true);
    setActionError(null);
    const result = await runCancel({
      environmentId: request.sourceEnvironmentId,
      input: {
        projectId: request.projectId,
        moveId: displayedMove.moveId,
      },
    });
    setCancelling(false);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const failure = squashAtomCommandFailure(result);
      setActionError(
        failure instanceof Error ? failure.message : gt`Could not cancel this transfer right now.`,
      );
      return;
    }
    if (result.value) {
      useProjectMoveStore.getState().applyStreamEvent(request.sourceEnvironmentId, {
        kind: "status",
        status: result.value,
      });
      if (isRecoveryLockedPhase(result.value.phase)) {
        useProjectMoveStore
          .getState()
          .reopenRecoveryToast(projectMoveScopeKey(request.sourceEnvironmentId, request.projectId));
        onClose();
        return;
      }
    }
    onClose();
  };

  const threads = useQuietThreadShells();
  const activeProjectThreads = threads.filter(
    (shell) =>
      shell.environmentId === request.sourceEnvironmentId &&
      shell.projectId === request.projectId &&
      shell.deletedAt === null &&
      threadRuntimeIsActive(shell.runtime),
  );

  if (effectiveStep === "progress" && displayedMove) {
    const startedFromHere = displayedMove.moveId in initiatedMoveById;
    const targetCandidate = targets.find(
      (candidate) => candidate.environmentId === displayedMove.targetEnvironmentId,
    );
    return (
      <ProjectMoveProgressDialog
        move={displayedMove}
        sourceLabel={sourceLabel}
        routeTransport={targetCandidate?.routeTransport ?? "connect_tunnel"}
        concurrentReadOnly={!startedFromHere}
        cancelling={cancelling}
        actionError={actionError}
        onCancel={() => void handleCancelMove()}
        onClose={onClose}
      />
    );
  }

  if (effectiveStep === "step2" && step2Info && selectedTarget) {
    return (
      <ProjectMoveStep2Dialog
        projectTitle={request.projectTitle}
        sourceLabel={sourceLabel}
        target={selectedTarget}
        preflight={preflight}
        step2={step2Info}
        gitChoice={gitChoice}
        onGitChoiceChange={setGitChoice}
        activeThreads={activeProjectThreads}
        canOpenFolder={canOpenFolder}
        submitting={submitting || preflightLoading}
        actionError={actionError ?? preflightError}
        onBack={() => {
          setActionError(null);
          setStep("confirm");
        }}
        onClose={onClose}
        onOpenFolder={handleOpenSourceFolder}
        onOpenConnect={openConnectSettings}
        onOpenThread={(threadId) => {
          onClose();
          void navigate({
            to: "/$environmentId/$threadId",
            params: buildThreadRouteParams(scopeThreadRef(request.sourceEnvironmentId, threadId)),
          });
        }}
        onRecheck={() => void handleRecheckStep2()}
        onConfirmStripGit={() => startMove(selectedTarget, true)}
      />
    );
  }

  return (
    <ProjectMoveConfirmDialog
      projectLabel={preflight?.projectTitle ?? request.projectTitle}
      sourceLabel={sourceLabel}
      targets={targets}
      effectiveTargetId={effectiveTargetId}
      selectedTarget={selectedTarget}
      preflight={preflight}
      preflightLoading={preflightLoading}
      detailsExpanded={detailsExpanded}
      submitting={submitting}
      errorMessage={actionError ?? preflightError}
      onSelectTarget={(targetId) => {
        setSelectedTargetId(targetId);
        setActionError(null);
      }}
      onToggleDetails={() => setDetailsExpanded((open) => !open)}
      onOpenConnect={openConnectSettings}
      onStartMove={(target) => startMove(target, false)}
      onClose={onClose}
    />
  );
}
