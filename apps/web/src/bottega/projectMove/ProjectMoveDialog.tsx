/**
 * [INPUT]: Active ProjectMoveDialogRequest (optional proposal ref and Step 2 state), shared target list, live preflight/start/accept/cancel RPCs, and local thread shells.
 * [OUTPUT]: ProjectMoveDialog container orchestrating Step 1 confirm, target-bound Step 2 No Git / blockers, and 3-stage progress views.
 * [POS]: Rendered inside ProjectMoveHost whenever the user initiates, confirms a proposal checklist for, or inspects a project move.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectMovePreflightResult } from "@t3tools/contracts/bottega";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useNavigate } from "@tanstack/react-router";
import { msg, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useQuietThreadShells } from "~/state/entities";
import { shellEnvironment } from "~/state/shell";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";

import {
  classifyPreflightStep2,
  extractProjectMoveError,
  formatProjectMoveErrorMessage,
  isActiveMovePhase,
  isMoveInRecovery,
  projectMoveScopeKey,
  type ClassifiedPreflightStep2,
  type ProjectMoveTargetCandidate,
} from "./projectMove.logic";
import {
  ProjectMoveConfirmDialog,
  ProjectMoveProgressDialog,
  ProjectMoveStep2Dialog,
} from "./ProjectMoveDialogView";
import {
  type ProjectMoveDialogRequest,
  useProjectMoveStatus,
  useProjectMoveStore,
  useProjectMovedOutNotice,
} from "./projectMoveStore";
import {
  useProjectMoveCommands,
  useProjectMoveEnvironmentsState,
  useProjectMoveTargets,
} from "./useProjectMoveTargets";

type DialogStep = "confirm" | "step2" | "progress";

interface BoundStep2State {
  readonly targetEnvironmentId: EnvironmentId;
  readonly info: ClassifiedPreflightStep2;
}

export function ProjectMoveDialog({
  request,
  onClose,
}: {
  readonly request: ProjectMoveDialogRequest;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const { environments } = useProjectMoveEnvironmentsState();
  const sourceEnv = environments.find((env) => env.environmentId === request.sourceEnvironmentId);
  const sourceLabel = sourceEnv?.label ?? request.sourceEnvironmentId;

  const targets = useProjectMoveTargets(request.sourceEnvironmentId);
  const selectableTargets = targets.filter((target) => target.selectable);

  const activeMove = useProjectMoveStatus(request.sourceEnvironmentId, request.projectId);
  const movedOutNotice = useProjectMovedOutNotice(request.sourceEnvironmentId, request.projectId);
  const initiatedMoveById = useProjectMoveStore((state) => state.initiatedMoveById);
  const recordInitiatedMove = useProjectMoveStore((state) => state.recordInitiatedMove);
  const recordPendingProposal = useProjectMoveStore((state) => state.recordPendingProposal);

  const {
    preflight: runPreflight,
    start: runStart,
    acceptProposal: runAcceptProposal,
    cancel: runCancel,
  } = useProjectMoveCommands();
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });
  const canOpenFolder = useAtomValue(
    shellEnvironment.openInEditor.permissionAtom(request.sourceEnvironmentId),
  );

  const [selectedTargetState, setSelectedTargetState] = useState<{
    readonly targetId: EnvironmentId;
    readonly label: string;
  } | null>(() => {
    const preferred =
      request.initialStep2?.targetEnvironmentId ?? request.initialTargetEnvironmentId;
    const matched =
      (preferred ? selectableTargets.find((t) => t.environmentId === preferred) : undefined) ??
      selectableTargets[0];
    return matched ? { targetId: matched.environmentId, label: matched.label } : null;
  });

  const [step, setStep] = useState<DialogStep>(() => {
    if (
      request.initialMode === "progress" ||
      (activeMove !== null && isActiveMovePhase(activeMove.phase))
    ) {
      return "progress";
    }
    if (request.initialStep2) {
      return "step2";
    }
    return "confirm";
  });
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [gitChoice, setGitChoice] = useState<"install" | "strip">("install");
  const [preflightState, setPreflightState] = useState<{
    readonly targetId: EnvironmentId | null;
    readonly data: ProjectMovePreflightResult | null;
    readonly error: string | null;
  }>({ targetId: null, data: null, error: null });
  const [step2State, setStep2State] = useState<BoundStep2State | null>(
    () => request.initialStep2 ?? null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const preflightSeqRef = useRef(0);
  const submitSeqRef = useRef(0);

  const preferredInitialId =
    request.initialStep2?.targetEnvironmentId ?? request.initialTargetEnvironmentId;
  const matchedSelection =
    selectedTargetState !== null
      ? (selectableTargets.find((t) => t.environmentId === selectedTargetState.targetId) ?? null)
      : null;
  const selectionLost = selectedTargetState !== null && matchedSelection === null;
  const autoTarget =
    selectedTargetState === null && step === "confirm"
      ? ((preferredInitialId
          ? selectableTargets.find((t) => t.environmentId === preferredInitialId)
          : undefined) ??
        selectableTargets[0] ??
        null)
      : null;

  // Never substitute another computer silently when the currently chosen target becomes unavailable.
  const selectedTarget = selectionLost ? null : (matchedSelection ?? autoTarget);
  const effectiveTargetId = selectedTarget?.environmentId ?? null;
  const selectionLostError =
    selectionLost && selectedTargetState !== null
      ? gt`${{ target: selectedTargetState.label }} is no longer available. Choose another computer to continue.`
      : null;

  const preflight = preflightState.targetId === effectiveTargetId ? preflightState.data : null;
  const preflightError =
    preflightState.targetId === effectiveTargetId ? preflightState.error : null;
  const preflightLoading =
    step !== "progress" &&
    effectiveTargetId !== null &&
    preflightState.targetId !== effectiveTargetId;

  const latestEffectiveTargetIdRef = useRef<EnvironmentId | null>(effectiveTargetId);
  const latestSelectableTargetIdsRef = useRef<ReadonlySet<EnvironmentId>>(
    new Set(selectableTargets.map((target) => target.environmentId)),
  );
  const isTargetStillEligible = (targetEnvironmentId: EnvironmentId): boolean =>
    latestEffectiveTargetIdRef.current === targetEnvironmentId &&
    latestSelectableTargetIdsRef.current.has(targetEnvironmentId);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- invalidates in-flight preflights and submissions whenever the selected target changes or disconnects
  useEffect(() => {
    const previousTargetId = latestEffectiveTargetIdRef.current;
    const nextSelectable = new Set(selectableTargets.map((target) => target.environmentId));
    latestEffectiveTargetIdRef.current = effectiveTargetId;
    latestSelectableTargetIdsRef.current = nextSelectable;
    if (
      previousTargetId !== effectiveTargetId ||
      (effectiveTargetId !== null && !nextSelectable.has(effectiveTargetId))
    ) {
      preflightSeqRef.current += 1;
      submitSeqRef.current += 1;
    }
  }, [effectiveTargetId, selectableTargets]);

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
        if (seq !== preflightSeqRef.current || !isTargetStillEligible(targetEnvironmentId)) {
          return null;
        }
        if (result._tag === "Failure") {
          if (isAtomCommandInterrupted(result)) return null;
          const failure = squashAtomCommandFailure(result);
          setPreflightState({
            targetId: targetEnvironmentId,
            data: null,
            error: formatProjectMoveErrorMessage(
              failure,
              m,
              m(msg("Could not check transfer readiness right now.")),
            ),
          });
          return null;
        }
        setPreflightState({
          targetId: targetEnvironmentId,
          data: result.value,
          error: null,
        });
        if (result.value.activeMove && isActiveMovePhase(result.value.activeMove.phase)) {
          if (isMoveInRecovery(result.value.activeMove)) {
            useProjectMoveStore
              .getState()
              .reopenRecoveryToast(
                projectMoveScopeKey(request.sourceEnvironmentId, request.projectId),
              );
            onClose();
          } else {
            setStep("progress");
          }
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
    if (
      effectiveTargetId !== target.environmentId ||
      !isTargetStillEligible(target.environmentId)
    ) {
      return;
    }
    const submitSeq = ++submitSeqRef.current;
    setSelectedTargetState({ targetId: target.environmentId, label: target.label });
    setSubmitting(true);
    setActionError(null);
    const execute = async () => {
      // Preserve agent proposal identity through confirmation and Git choice so `acceptProposal`
      // can authorize `waiting_turn_end` when the proposing turn is still running.
      if (request.proposal) {
        const proposal = request.proposal;
        const result = await runAcceptProposal({
          environmentId: request.sourceEnvironmentId,
          input: {
            threadId: proposal.threadId,
            turnItemId: proposal.turnItemId,
            targetEnvironmentId: target.environmentId,
            ...(stripGit ? { stripGit: true } : {}),
          },
        });
        if (result._tag === "Failure") {
          if (isAtomCommandInterrupted(result)) return;
          if (submitSeq !== submitSeqRef.current || !isTargetStillEligible(target.environmentId)) {
            return;
          }
          const failure = squashAtomCommandFailure(result);
          const extracted = extractProjectMoveError(failure);
          if (extracted?.code === "preflight_blocked") {
            const blockers = extracted.blockers ?? [];
            if (blockers.length > 0) {
              const classified = classifyPreflightStep2({
                blockers,
                requiresGitChoice: false,
              });
              if (classified !== null) {
                setStep2State({ targetEnvironmentId: target.environmentId, info: classified });
                setGitChoice("install");
                setStep("step2");
                return;
              }
            } else if (!stripGit) {
              const refreshed = await fetchPreflight(target.environmentId, false);
              if (
                submitSeq !== submitSeqRef.current ||
                !isTargetStillEligible(target.environmentId)
              ) {
                return;
              }
              if (refreshed?.requiresGitChoice || blockers.length === 0) {
                setStep2State({
                  targetEnvironmentId: target.environmentId,
                  info: { kind: "gitless", blockers: [], requiresConnectSettings: false },
                });
                setGitChoice("install");
                setStep("step2");
                return;
              }
            }
          }
          setActionError(
            formatProjectMoveErrorMessage(
              failure,
              m,
              m(msg("Could not start moving this project.")),
            ),
          );
          return;
        }
        if (result.value.status === "waiting_turn_end") {
          recordPendingProposal({
            sourceEnvironmentId: request.sourceEnvironmentId,
            projectId: request.projectId,
            threadId: proposal.threadId,
            turnItemId: proposal.turnItemId,
            targetEnvironmentId: target.environmentId,
            targetLabel: target.label,
            projectTitle: preflight?.projectTitle ?? request.projectTitle,
            sourceLabel,
          });
          onClose();
          return;
        }
        if (result.value.status === "started" && result.value.move) {
          recordInitiatedMove({
            moveId: result.value.move.moveId,
            sourceEnvironmentId: request.sourceEnvironmentId,
            projectId: request.projectId,
            projectTitle: result.value.move.projectTitle,
            sourceLabel: result.value.move.sourceLabel,
            targetEnvironmentId: result.value.move.targetEnvironmentId,
            targetLabel: result.value.move.targetLabel,
          });
          useProjectMoveStore.getState().applyStreamEvent(request.sourceEnvironmentId, {
            kind: "status",
            status: result.value.move,
          });
          setStep("progress");
          return;
        }
        onClose();
        return;
      }

      const latest =
        !stripGit && preflight && preflight.targetEnvironmentId === target.environmentId
          ? preflight
          : await fetchPreflight(target.environmentId, stripGit);
      if (!latest) return;
      if (submitSeq !== submitSeqRef.current || !isTargetStillEligible(target.environmentId)) {
        return;
      }

      if (latest.activeMove && isActiveMovePhase(latest.activeMove.phase)) {
        if (isMoveInRecovery(latest.activeMove)) {
          useProjectMoveStore
            .getState()
            .reopenRecoveryToast(
              projectMoveScopeKey(request.sourceEnvironmentId, request.projectId),
            );
          onClose();
        } else {
          setStep("progress");
        }
        return;
      }

      const classified = classifyPreflightStep2(latest);
      if (classified !== null) {
        setStep2State({ targetEnvironmentId: target.environmentId, info: classified });
        setGitChoice("install");
        setStep("step2");
        return;
      }

      if (submitSeq !== submitSeqRef.current || !isTargetStillEligible(target.environmentId)) {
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
        if (submitSeq !== submitSeqRef.current || !isTargetStillEligible(target.environmentId)) {
          return;
        }
        const failure = squashAtomCommandFailure(result);
        const refreshed = await fetchPreflight(target.environmentId, stripGit);
        if (submitSeq !== submitSeqRef.current || !isTargetStillEligible(target.environmentId)) {
          return;
        }
        if (refreshed) {
          const nextStep2 = classifyPreflightStep2(refreshed);
          if (nextStep2 !== null) {
            setStep2State({ targetEnvironmentId: target.environmentId, info: nextStep2 });
            setStep("step2");
            return;
          }
        }
        setActionError(
          formatProjectMoveErrorMessage(failure, m, m(msg("Could not start moving this project."))),
        );
        return;
      }

      recordInitiatedMove({
        moveId: result.value.moveId,
        sourceEnvironmentId: request.sourceEnvironmentId,
        projectId: request.projectId,
        projectTitle: result.value.projectTitle,
        sourceLabel: result.value.sourceLabel,
        targetEnvironmentId: result.value.targetEnvironmentId,
        targetLabel: result.value.targetLabel,
      });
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
    if (
      classified === null ||
      (request.proposal !== undefined &&
        classified.kind === "active_threads" &&
        latest.blockers.every((blocker) => blocker.code === "active_threads"))
    ) {
      setStep2State(null);
      setStep("confirm");
    } else {
      setStep2State({ targetEnvironmentId: selectedTarget.environmentId, info: classified });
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
        formatProjectMoveErrorMessage(
          failure,
          m,
          m(msg("Could not cancel this transfer right now.")),
        ),
      );
      return;
    }
    if (result.value) {
      useProjectMoveStore.getState().applyStreamEvent(request.sourceEnvironmentId, {
        kind: "status",
        status: result.value,
      });
      if (isMoveInRecovery(result.value)) {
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

  if (movedOutNotice !== null) {
    return null;
  }

  if (effectiveStep === "progress" && displayedMove) {
    if (isMoveInRecovery(displayedMove)) {
      return null;
    }
    const startedFromHere = displayedMove.moveId in initiatedMoveById;
    return (
      <ProjectMoveProgressDialog
        move={displayedMove}
        sourceLabel={sourceLabel}
        concurrentReadOnly={!startedFromHere}
        cancelling={cancelling}
        actionError={actionError}
        onCancel={() => void handleCancelMove()}
        onClose={onClose}
      />
    );
  }

  const boundStep2 =
    effectiveStep === "step2" &&
    step2State !== null &&
    selectedTarget !== null &&
    step2State.targetEnvironmentId === selectedTarget.environmentId
      ? step2State.info
      : null;

  if (boundStep2 !== null && selectedTarget !== null) {
    return (
      <ProjectMoveStep2Dialog
        projectTitle={request.projectTitle}
        sourceLabel={sourceLabel}
        target={selectedTarget}
        preflight={preflight}
        step2={boundStep2}
        gitChoice={gitChoice}
        onGitChoiceChange={setGitChoice}
        activeThreads={activeProjectThreads}
        canOpenFolder={canOpenFolder}
        submitting={submitting || preflightLoading}
        actionError={actionError ?? preflightError}
        onBack={() => {
          setActionError(null);
          setStep2State(null);
          setGitChoice("install");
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
      errorMessage={selectionLostError ?? actionError ?? preflightError}
      onSelectTarget={(targetId) => {
        const picked = targets.find((target) => target.environmentId === targetId);
        setSelectedTargetState({
          targetId,
          label: picked?.label ?? targetId,
        });
        setStep("confirm");
        setStep2State(null);
        setGitChoice("install");
        setActionError(null);
      }}
      onToggleDetails={() => setDetailsExpanded((open) => !open)}
      onOpenConnect={openConnectSettings}
      onStartMove={(target) => startMove(target, false)}
      onClose={onClose}
    />
  );
}
