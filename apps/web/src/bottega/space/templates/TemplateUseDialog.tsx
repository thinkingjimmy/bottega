/**
 * [INPUT]: Target computer's `InstalledTemplateRecord`, connected writable computers/projects, host provider model catalog, and deferred upload/submit/status RPCs.
 * [OUTPUT]: F2-D two-step "Use template" dialog with deterministic 7-type form layout, Settings-style options block, borderless composer bottom bar, 0-byte pre-confirm file staging, and 4 recovery states.
 * [POS]: Creation modal opened from Space's New menu and the Official Templates marketplace / 3rd-column detail panel.
 * [PROTOCOL]: Update this header when making changes.
 */

import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledTemplateRecord,
  OpenArtifactTemplateAttachmentRef,
  OpenArtifactTemplateInputField,
  OpenArtifactTemplateSubmitInput,
} from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { createModelSelection } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useLocale, useMessages } from "gt-react";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ChevronDownIcon,
  FileTextIcon,
  FolderIcon,
  LockIcon,
  PaperclipIcon,
  RefreshCwIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { ComposerSelectControl } from "~/components/chat/ComposerControl";
import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { cn, randomUUID } from "~/lib/utils";
import { getCustomModelOptionsByInstance } from "~/modelSelection";
import {
  NO_PROVIDER_MODEL_SELECTION,
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "~/providerInstances";
import { rememberOpenArtifactSeed } from "../spaceArtifactSummaryCache.logic";
import { TemplateIcon } from "./TemplateIcon";
import { TemplateInstallDialog } from "./TemplateLifecycleDialogs";
import { createTemplateLocalFile, uploadTemplateLocalFiles } from "./templateAttachmentUpload";
import {
  buildInitialTemplateFormState,
  buildTemplateSubmitInputs,
  canPollTemplateSubmissionOnHost,
  extractTemplateError,
  partitionTemplateInputs,
  reconcileTemplateFormState,
  resolveTemplateDisplayText,
  resolveTemplateFieldCopy,
  resolveTemplateModeLabel,
  resolveTemplateOptionLabel,
  validateTemplateForm,
  type TemplateFormValues,
  type TemplateLocalFile,
} from "./templateForm.logic";
import {
  useInstalledTemplatesByEnvironment,
  useTemplateSubmissionEnvironment,
} from "./useSpaceTemplates";

const AUTO_SELECT_VALUE = "__bottega_auto__";

interface DestinationOption {
  readonly value: string;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly connected: boolean;
  readonly projectId: ProjectId;
  readonly projectLabel: string;
  readonly workspaceRoot: string;
  readonly defaultModelSelection: ModelSelection | null;
  readonly isScratch: boolean;
}

type UseDialogStep = "form" | "review";

type SubmissionRecoveryState =
  | { readonly kind: "idle" }
  | { readonly kind: "uploading" }
  | { readonly kind: "not_installed" }
  | {
      readonly kind: "digest_changed";
      readonly fromVersion: string;
      readonly toVersion: string;
      readonly awaitingRefresh: boolean;
      readonly staleDigest: string | null;
      readonly staleListRef: ReadonlyArray<InstalledTemplateRecord> | undefined;
    }
  | {
      readonly kind: "in_progress";
      readonly phase: "launching" | "message_accepted" | "reconnecting";
      readonly submissionId: string;
      readonly environmentId: EnvironmentId;
      readonly threadId: ThreadId | null;
      readonly message: string | null;
    }
  | {
      readonly kind: "ended_without_artifact";
      readonly environmentId: EnvironmentId;
      readonly threadId: ThreadId;
      readonly reason: string;
    };

function destinationKey(environmentId: EnvironmentId, projectId: ProjectId): string {
  return `${environmentId}:${projectId}`;
}

const RECONNECT_BACKOFF_MS = [1_500, 3_000, 6_000] as const;

export interface TemplateUseDialogProps {
  readonly initialEnvironmentId: EnvironmentId;
  readonly initialProjectId?: ProjectId | null | undefined;
  readonly template: InstalledTemplateRecord;
  readonly onClose: () => void;
  readonly uploadFiles?: typeof uploadTemplateLocalFiles | undefined;
}

export function TemplateUseDialog({
  initialEnvironmentId,
  initialProjectId = null,
  template: initialTemplate,
  onClose,
  uploadFiles = uploadTemplateLocalFiles,
}: TemplateUseDialogProps) {
  const gt = useGT();
  const translate = useMessages();
  const locale = useLocale();
  const navigate = useNavigate();
  const {
    byEnvironmentId: installedByEnv,
    loadedEnvironmentIds,
    pending: installedPending,
  } = useInstalledTemplatesByEnvironment();

  const [selectedDestinationKey, setSelectedDestinationKey] = useState<string>(() =>
    initialProjectId ? destinationKey(initialEnvironmentId, initialProjectId) : "",
  );
  const [recovery, setRecovery] = useState<SubmissionRecoveryState>({ kind: "idle" });

  const requestedEnvId: EnvironmentId = selectedDestinationKey.includes(":")
    ? (selectedDestinationKey.slice(0, selectedDestinationKey.indexOf(":")) as EnvironmentId)
    : initialEnvironmentId;
  const activeProgressEnvId = recovery.kind === "in_progress" ? recovery.environmentId : null;

  const submissionEnv = useTemplateSubmissionEnvironment(requestedEnvId, activeProgressEnvId);
  const {
    primaryEnvironmentId,
    environments,
    machines,
    projects,
    targetProviders: targetProvidersRaw,
    targetSettings,
    activeProgressConnected,
    latestChangeEventId,
    onNavigateOverride,
  } = submissionEnv;

  const writableHosts = environments
    .filter((env) => env.writable)
    .toSorted(
      (a, b) =>
        Number(b.environmentId === initialEnvironmentId) -
        Number(a.environmentId === initialEnvironmentId),
    );
  const connectedWritableHosts = writableHosts.filter((env) => env.connected);
  const multiHost = writableHosts.length > 1;

  const allDestinationOptions: DestinationOption[] = writableHosts.flatMap((host) => {
    const hostProjects = projects
      .filter((project) => project.environmentId === host.environmentId)
      .toSorted((a, b) => Number(Boolean(a.isScratch)) - Number(Boolean(b.isScratch)));
    return hostProjects.map((project) => ({
      value: destinationKey(host.environmentId, project.id),
      environmentId: host.environmentId,
      environmentLabel: host.label,
      connected: host.connected,
      projectId: project.id,
      projectLabel: project.isScratch ? gt`Uncategorized` : project.title,
      workspaceRoot: project.workspaceRoot,
      defaultModelSelection: project.defaultModelSelection ?? null,
      isScratch: Boolean(project.isScratch),
    }));
  });
  const destinationOptions = allDestinationOptions.filter((opt) => opt.connected);

  // Never silently fall back to another computer when an explicitly chosen (or initial) computer disconnects or loses its projects.
  const selectedDestination = selectedDestinationKey
    ? (allDestinationOptions.find((opt) => opt.value === selectedDestinationKey) ?? null)
    : (allDestinationOptions.find((opt) => opt.environmentId === initialEnvironmentId) ?? null);
  const targetEnvironmentId = selectedDestination?.environmentId ?? initialEnvironmentId;
  const targetEnvironmentMeta = environments.find(
    (env) => env.environmentId === targetEnvironmentId,
  );
  const targetHostConnected = targetEnvironmentMeta?.connected ?? false;
  const targetEnvironmentLabel =
    selectedDestination?.environmentLabel ?? targetEnvironmentMeta?.label ?? targetEnvironmentId;

  const [activeTemplate, setActiveTemplate] = useState<InstalledTemplateRecord>(initialTemplate);
  const [step, setStep] = useState<UseDialogStep>("form");
  const [installDialogOpen, setInstallDialogOpen] = useState(false);

  const initialForm = useState(() => buildInitialTemplateFormState(initialTemplate))[0];
  const [modeId, setModeId] = useState<string | null>(initialForm.modeId);
  const [values, setValues] = useState<TemplateFormValues>(initialForm.values);
  const [userNotes, setUserNotes] = useState("");
  // Files remain strictly in browser memory until final confirmation in Step 2.
  const [localFiles, setLocalFiles] = useState<ReadonlyArray<TemplateLocalFile>>([]);
  const [explicitModelByEnv, setExplicitModelByEnv] = useState<
    Readonly<Record<string, ModelSelection>>
  >({});
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  // Tracks the active submission bound strictly to the reviewed destination and payload snapshot.
  const activeSubmissionRef = useRef<{
    readonly submissionId: string;
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly payload: OpenArtifactTemplateSubmitInput;
    readonly attachments: ReadonlyArray<OpenArtifactTemplateAttachmentRef>;
    readonly filesSignature: string;
  } | null>(null);
  const [rejectedDigests, setRejectedDigests] = useState<ReadonlySet<string>>(() => new Set());
  const [reconnectSchedule, setReconnectSchedule] = useState({ attempt: 0, tick: 0 });
  const mountedRef = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks mounted lifetime so delayed async RPC responses after unmount are discarded
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const abortUploadRef = useRef<AbortController | null>(null);
  const inFlightPollSubmissionIdRef = useRef<string | null>(null);
  const pendingRecheckSubmissionIdRef = useRef<string | null>(null);
  const trackedSubmissionIdRef = useRef<string | null>(null);
  const lastCheckedChangeEventIdRef = useRef<string | null>(latestChangeEventId);
  const prevProgressConnectedRef = useRef<boolean>(activeProgressConnected);

  const targetProviders = resolveProvidersForCwd(
    targetProvidersRaw,
    selectedDestination?.workspaceRoot ?? null,
  );
  const instanceEntries = providerInstanceEntriesFor(
    targetProviders,
    targetSettings,
    selectedDestination?.projectId ?? null,
  );

  const resolvedProjectSettings = selectedDestination
    ? resolveProjectSettings(targetSettings, selectedDestination.projectId, {
        defaultModelSelection: selectedDestination.defaultModelSelection,
      }).settings
    : null;
  const preferredDefault = resolvedProjectSettings?.defaultModelSelection ?? null;
  const enabledPreferred =
    preferredDefault &&
    instanceEntries.some(
      (entry) => entry.instanceId === preferredDefault.instanceId && entry.enabled,
    )
      ? preferredDefault
      : null;
  const projectDefaultModel =
    enabledPreferred ??
    resolveProjectDefaultProviderModelSelection(
      targetProviders,
      targetSettings,
      selectedDestination?.projectId ?? null,
    );
  const [selectionNow] = useState(() => Date.now());
  const fallbackModel = resolveNewThreadModelSelection({
    defaultSelection: projectDefaultModel,
    fallbackSelection: targetSettings.fallbackModelSelection,
    providers: targetProviders,
    settings: targetSettings,
    projectId: selectedDestination?.projectId ?? null,
    now: selectionNow,
  }).selection;
  const explicitSelection = explicitModelByEnv[targetEnvironmentId] ?? null;
  const resolvedModelSelection: ModelSelection | null =
    explicitSelection &&
    instanceEntries.some(
      (entry) => entry.instanceId === explicitSelection.instanceId && entry.enabled,
    )
      ? explicitSelection
      : fallbackModel;

  const activeInstanceId =
    resolvedModelSelection?.instanceId ??
    instanceEntries[0]?.instanceId ??
    NO_PROVIDER_MODEL_SELECTION.instanceId;
  const activeModel = resolvedModelSelection?.model ?? "";
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    targetSettings,
    targetProviders,
    activeInstanceId,
    activeModel,
  );

  // Live installed template on the currently selected target computer (strictly local, no marketplace cache).
  const targetHostInstalledAuthoritative = loadedEnvironmentIds.has(targetEnvironmentId);
  const targetHostInstalledList = targetHostInstalledAuthoritative
    ? installedByEnv.get(targetEnvironmentId)
    : undefined;
  const liveTargetTemplate =
    targetHostInstalledList?.find(
      (item) => item.id === activeTemplate.id || item.uid === activeTemplate.uid,
    ) ?? null;
  const targetTemplateKnownMissing =
    !installedPending &&
    targetHostInstalledAuthoritative &&
    targetHostInstalledList !== undefined &&
    liveTargetTemplate === null;

  const displayText = resolveTemplateDisplayText(activeTemplate, locale);
  const { primaryFields, optionFields } = partitionTemplateInputs(activeTemplate.inputs);
  const validation = validateTemplateForm({
    template: activeTemplate,
    modeId,
    values,
    localFiles,
  });

  const isBusy =
    recovery.kind === "uploading" ||
    (recovery.kind === "in_progress" && recovery.phase === "launching");

  const navigateToArtifactOrThread = useEffectEvent(
    (environmentId: EnvironmentId, threadId: ThreadId, artifactId: string | null) => {
      if (artifactId) {
        rememberOpenArtifactSeed(environmentId, {
          id: artifactId as Parameters<typeof rememberOpenArtifactSeed>[1]["id"],
          title: displayText.name,
          type: activeTemplate.base,
          pinned: false,
        });
        onClose();
        const target = {
          to: "/apps/space/artifact/$artifactId" as const,
          params: { artifactId },
          search: {
            ...(environmentId === primaryEnvironmentId ? {} : { environmentId }),
            from: "space" as const,
          },
        };
        if (onNavigateOverride) {
          onNavigateOverride(target);
        } else {
          void navigate(target);
        }
        return;
      }
      onClose();
      const target = {
        to: "/$environmentId/$threadId" as const,
        params: { environmentId, threadId },
      };
      if (onNavigateOverride) {
        onNavigateOverride(target);
      } else {
        void navigate(target);
      }
    },
  );

  const isBoundSubmissionActive = (environmentId: EnvironmentId, submissionId: string): boolean => {
    const bound = activeSubmissionRef.current;
    return (
      mountedRef.current &&
      bound !== null &&
      bound.environmentId === environmentId &&
      bound.submissionId === submissionId
    );
  };

  const pollSubmissionStatus = useEffectEvent(
    (
      environmentId: EnvironmentId,
      submissionId: string,
      initialSource: "signal" | "reconnect" | "backoff" | "manual",
    ): Promise<void> => {
      const bound = activeSubmissionRef.current;
      if (
        !canPollTemplateSubmissionOnHost(
          bound ? { environmentId: bound.environmentId, submissionId: bound.submissionId } : null,
          environmentId,
        ) ||
        bound?.submissionId !== submissionId
      ) {
        return Promise.resolve();
      }
      if (inFlightPollSubmissionIdRef.current === submissionId) {
        pendingRecheckSubmissionIdRef.current = submissionId;
        return Promise.resolve();
      }
      const runPoll = (source: "signal" | "reconnect" | "backoff" | "manual"): Promise<void> => {
        inFlightPollSubmissionIdRef.current = submissionId;
        return submissionEnv
          .getSubmissionStatus({
            environmentId,
            input: { submissionId },
          })
          .then((status) => {
            if (!isBoundSubmissionActive(environmentId, submissionId)) {
              return;
            }
            if (status.phase === "artifact_created") {
              activeSubmissionRef.current = null;
              setReconnectSchedule({ attempt: 0, tick: 0 });
              navigateToArtifactOrThread(environmentId, status.threadId, status.artifactId);
              return;
            }
            if (status.phase === "ended_without_artifact") {
              activeSubmissionRef.current = null;
              setReconnectSchedule({ attempt: 0, tick: 0 });
              setRecovery({
                kind: "ended_without_artifact",
                environmentId,
                threadId: status.threadId,
                reason: status.reason,
              });
              return;
            }
            if (status.phase === "launching" || status.phase === "message_accepted") {
              setReconnectSchedule({ attempt: 0, tick: 0 });
              setRecovery({
                kind: "in_progress",
                phase: status.phase,
                submissionId,
                environmentId,
                threadId: status.threadId,
                message: null,
              });
              return;
            }
            // `not_found` is only meaningful on the original host; allow safe retry with same submissionId.
            if (source === "backoff") {
              setReconnectSchedule((cur) => ({ attempt: cur.attempt + 1, tick: cur.tick + 1 }));
            } else if (source === "reconnect") {
              setReconnectSchedule((cur) => ({ attempt: 1, tick: cur.tick + 1 }));
            } else {
              // Signal/manual poll settled while still reconnecting: re-arm backoff timer without burning an attempt.
              setReconnectSchedule((cur) => ({ attempt: cur.attempt, tick: cur.tick + 1 }));
            }
            setRecovery({
              kind: "in_progress",
              phase: "reconnecting",
              submissionId,
              environmentId,
              threadId: null,
              message: gt`Original host has not recorded this submission yet. Retry sending safely.`,
            });
          })
          .catch((cause) => {
            if (!isBoundSubmissionActive(environmentId, submissionId)) {
              return;
            }
            const parsed = extractTemplateError(cause);
            if (source === "backoff") {
              setReconnectSchedule((cur) => ({ attempt: cur.attempt + 1, tick: cur.tick + 1 }));
            } else if (source === "reconnect") {
              setReconnectSchedule((cur) => ({ attempt: 1, tick: cur.tick + 1 }));
            } else {
              setReconnectSchedule((cur) => ({ attempt: cur.attempt, tick: cur.tick + 1 }));
            }
            setRecovery((prev) =>
              prev.kind === "in_progress" &&
              prev.submissionId === submissionId &&
              prev.environmentId === environmentId
                ? {
                    ...prev,
                    phase: "reconnecting",
                    message:
                      parsed.message ??
                      gt`Still waiting for connection to ${{ host: targetEnvironmentLabel }}.`,
                  }
                : prev,
            );
          })
          .finally(() => {
            if (inFlightPollSubmissionIdRef.current === submissionId) {
              inFlightPollSubmissionIdRef.current = null;
            }
            if (pendingRecheckSubmissionIdRef.current === submissionId) {
              pendingRecheckSubmissionIdRef.current = null;
              if (isBoundSubmissionActive(environmentId, submissionId)) {
                void runPoll("signal");
              }
            }
          });
      };
      return runPoll(initialSource);
    },
  );

  function handleCheckStatusClick(environmentId: EnvironmentId, submissionId: string) {
    setReconnectSchedule((cur) => ({ attempt: 0, tick: cur.tick + 1 }));
    setCheckingStatus(true);
    void pollSubmissionStatus(environmentId, submissionId, "manual").finally(() => {
      if (mountedRef.current) {
        setCheckingStatus(false);
      }
    });
  }

  const inProgressEnvId = recovery.kind === "in_progress" ? recovery.environmentId : null;
  const inProgressSubmissionId = recovery.kind === "in_progress" ? recovery.submissionId : null;
  const inProgressPhase = recovery.kind === "in_progress" ? recovery.phase : null;

  // Re-check submission status strictly on new library change events, reconnect transitions,
  // or bounded backoff retries while reconnecting (serialized per submission with queued follow-up on missed events).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reconciles in-flight template submission upon reconnect or new OpenArtifact library broadcast
  useEffect(() => {
    if (!inProgressEnvId || !inProgressSubmissionId) {
      trackedSubmissionIdRef.current = null;
      pendingRecheckSubmissionIdRef.current = null;
      prevProgressConnectedRef.current = activeProgressConnected;
      lastCheckedChangeEventIdRef.current = latestChangeEventId;
      return;
    }

    const isFirstTrack = trackedSubmissionIdRef.current !== inProgressSubmissionId;
    const prevConnected = prevProgressConnectedRef.current;
    const prevEventId = lastCheckedChangeEventIdRef.current;
    trackedSubmissionIdRef.current = inProgressSubmissionId;
    prevProgressConnectedRef.current = activeProgressConnected;
    lastCheckedChangeEventIdRef.current = latestChangeEventId;

    if (!activeProgressConnected) {
      return;
    }

    // On first track of a submission, ignore pre-existing events so they never trigger an immediate spurious poll,
    // while still allowing bounded backoff scheduling when starting directly in `reconnecting`.
    if (!isFirstTrack) {
      const justReconnected = !prevConnected && activeProgressConnected;
      const hasNewEvent = latestChangeEventId !== null && latestChangeEventId !== prevEventId;
      if (justReconnected) {
        void pollSubmissionStatus(inProgressEnvId, inProgressSubmissionId, "reconnect");
        return;
      }
      if (hasNewEvent) {
        void pollSubmissionStatus(inProgressEnvId, inProgressSubmissionId, "signal");
        return;
      }
    }

    if (
      inProgressPhase === "reconnecting" &&
      reconnectSchedule.tick >= 0 &&
      reconnectSchedule.attempt < RECONNECT_BACKOFF_MS.length
    ) {
      const delayMs = RECONNECT_BACKOFF_MS[reconnectSchedule.attempt] ?? 6_000;
      const timer = setTimeout(() => {
        void pollSubmissionStatus(inProgressEnvId, inProgressSubmissionId, "backoff");
      }, delayMs);
      return () => clearTimeout(timer);
    }
  }, [
    activeProgressConnected,
    inProgressEnvId,
    inProgressPhase,
    inProgressSubmissionId,
    latestChangeEventId,
    reconnectSchedule.attempt,
    reconnectSchedule.tick,
  ]);

  const awaitingDigestRefresh = recovery.kind === "digest_changed" && recovery.awaitingRefresh;

  // Complete digest recovery strictly after an authoritative fresh InstalledTemplateRecord snapshot arrives
  // (ignoring pending/failed fallback arrays so stale or empty fallback values never report false `not_installed`).
  const digestRefreshSnapshotArrived =
    awaitingDigestRefresh &&
    targetHostInstalledAuthoritative &&
    targetHostInstalledList !== undefined &&
    (targetHostInstalledList !== recovery.staleListRef ||
      (liveTargetTemplate !== null &&
        recovery.staleDigest !== null &&
        liveTargetTemplate.digest !== recovery.staleDigest));

  if (digestRefreshSnapshotArrived) {
    if (liveTargetTemplate === null) {
      setRecovery({ kind: "not_installed" });
    } else {
      const reconciled = reconcileTemplateFormState(liveTargetTemplate, {
        modeId,
        values,
        localFiles,
      });
      const reconciledValidation = validateTemplateForm({
        template: liveTargetTemplate,
        modeId: reconciled.modeId,
        values: reconciled.values,
        localFiles: reconciled.localFiles,
      });
      setActiveTemplate(liveTargetTemplate);
      setModeId(reconciled.modeId);
      setValues(reconciled.values);
      setLocalFiles(reconciled.localFiles);
      setRecovery((prev) =>
        prev.kind === "digest_changed"
          ? {
              ...prev,
              toVersion: liveTargetTemplate.version,
              awaitingRefresh: false,
              staleDigest: null,
              staleListRef: undefined,
            }
          : prev,
      );
      if (!reconciledValidation.valid) {
        setStep("form");
      }
    }
  }

  function handleDestinationChange(nextKey: string | null) {
    if (!nextKey) return;
    abortUploadRef.current?.abort();
    abortUploadRef.current = null;
    setSelectedDestinationKey(nextKey);
    activeSubmissionRef.current = null;
    inFlightPollSubmissionIdRef.current = null;
    pendingRecheckSubmissionIdRef.current = null;
    setReconnectSchedule({ attempt: 0, tick: 0 });
    setInlineError(null);
    // Preserve all in-memory form inputs and local files; require fresh review before sending elsewhere.
    setRecovery({ kind: "idle" });
    setStep("form");
  }

  function handleAddFiles(inputKey: string, fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const added = Array.from(fileList).map((file) => createTemplateLocalFile(inputKey, file));
    setLocalFiles((prev) => [...prev, ...added]);
    setInlineError(null);
  }

  function handleRemoveFile(fileId: string) {
    setLocalFiles((prev) => prev.filter((item) => item.id !== fileId));
  }

  function handleNextReview() {
    if (
      !validation.valid ||
      !selectedDestination ||
      !targetHostConnected ||
      !resolvedModelSelection ||
      awaitingDigestRefresh
    ) {
      return;
    }
    setInlineError(null);
    if (targetTemplateKnownMissing) {
      setRecovery({ kind: "not_installed" });
    } else if (liveTargetTemplate !== null && liveTargetTemplate.digest !== activeTemplate.digest) {
      const prevVersion = activeTemplate.version;
      const reconciled = reconcileTemplateFormState(liveTargetTemplate, {
        modeId,
        values,
        localFiles,
      });
      const reconciledValidation = validateTemplateForm({
        template: liveTargetTemplate,
        modeId: reconciled.modeId,
        values: reconciled.values,
        localFiles: reconciled.localFiles,
      });
      setActiveTemplate(liveTargetTemplate);
      setModeId(reconciled.modeId);
      setValues(reconciled.values);
      setLocalFiles(reconciled.localFiles);
      setRecovery({
        kind: "digest_changed",
        fromVersion: prevVersion,
        toVersion: liveTargetTemplate.version,
        awaitingRefresh: false,
        staleDigest: null,
        staleListRef: undefined,
      });
      if (!reconciledValidation.valid) {
        setStep("form");
        return;
      }
    } else {
      setRecovery({ kind: "idle" });
    }
    setStep("review");
  }

  function handleGoInstallOnTarget() {
    // Keep the form dialog mounted so all user inputs and local files stay intact across install or cancel.
    setInstallDialogOpen(true);
  }

  async function dispatchBoundSubmission(
    environmentId: EnvironmentId,
    payload: OpenArtifactTemplateSubmitInput,
    templateForSubmit: InstalledTemplateRecord,
  ) {
    setReconnectSchedule({ attempt: 0, tick: 0 });
    pendingRecheckSubmissionIdRef.current = null;
    setRecovery({
      kind: "in_progress",
      phase: "launching",
      submissionId: payload.submissionId,
      environmentId,
      threadId: null,
      message: null,
    });

    try {
      const result = await submissionEnv.submit({
        environmentId,
        input: payload,
      });

      if (!isBoundSubmissionActive(environmentId, payload.submissionId)) {
        return;
      }

      if (result.phase === "artifact_created") {
        activeSubmissionRef.current = null;
        navigateToArtifactOrThread(environmentId, result.threadId, result.artifactId);
        return;
      }
      if (result.phase === "ended_without_artifact") {
        activeSubmissionRef.current = null;
        setRecovery({
          kind: "ended_without_artifact",
          environmentId,
          threadId: result.threadId,
          reason: result.reason,
        });
        return;
      }
      setRecovery({
        kind: "in_progress",
        phase: result.phase,
        submissionId: payload.submissionId,
        environmentId,
        threadId: result.threadId,
        message: null,
      });
    } catch (cause) {
      if (!isBoundSubmissionActive(environmentId, payload.submissionId)) {
        return;
      }
      const parsed = extractTemplateError(cause);
      if (parsed.code === "template_not_installed") {
        activeSubmissionRef.current = null;
        setRecovery({ kind: "not_installed" });
        return;
      }
      if (parsed.code === "template_digest_changed") {
        activeSubmissionRef.current = null;
        const nextRejected = new Set(rejectedDigests);
        nextRejected.add(templateForSubmit.digest);
        setRejectedDigests(nextRejected);
        submissionEnv.refreshInstalled(environmentId);
        const fromVersion = activeTemplate.version;
        const nextRecord =
          liveTargetTemplate !== null &&
          liveTargetTemplate.digest !== templateForSubmit.digest &&
          !nextRejected.has(liveTargetTemplate.digest)
            ? liveTargetTemplate
            : null;
        if (nextRecord !== null) {
          const reconciled = reconcileTemplateFormState(nextRecord, {
            modeId,
            values,
            localFiles,
          });
          const reconciledValidation = validateTemplateForm({
            template: nextRecord,
            modeId: reconciled.modeId,
            values: reconciled.values,
            localFiles: reconciled.localFiles,
          });
          setActiveTemplate(nextRecord);
          setModeId(reconciled.modeId);
          setValues(reconciled.values);
          setLocalFiles(reconciled.localFiles);
          setRecovery({
            kind: "digest_changed",
            fromVersion,
            toVersion: nextRecord.version,
            awaitingRefresh: false,
            staleDigest: null,
            staleListRef: undefined,
          });
          if (!reconciledValidation.valid) {
            setStep("form");
          }
          return;
        }
        // Wait for a fresh InstalledTemplateRecord snapshot before allowing confirmation.
        setRecovery({
          kind: "digest_changed",
          fromVersion,
          toVersion: parsed.currentVersion ?? fromVersion,
          awaitingRefresh: true,
          staleDigest: templateForSubmit.digest,
          staleListRef: targetHostInstalledList,
        });
        return;
      }
      if (parsed.code === "invalid_request" || parsed.code === "conflict") {
        activeSubmissionRef.current = null;
        setRecovery({ kind: "idle" });
        setInlineError(parsed.message ?? gt`Could not start creating from this template.`);
        return;
      }
      // Transient transport/reconnect drop after dispatch: recover with the same submissionId.
      setReconnectSchedule({ attempt: 0, tick: 0 });
      setRecovery({
        kind: "in_progress",
        phase: "reconnecting",
        submissionId: payload.submissionId,
        environmentId,
        threadId: null,
        message:
          parsed.message ??
          gt`Connection interrupted. Check status to resume without creating a duplicate thread.`,
      });
    }
  }

  async function handleRetryBoundSubmission() {
    const bound = activeSubmissionRef.current;
    if (!bound || !activeProgressConnected) return;
    setInlineError(null);
    await dispatchBoundSubmission(bound.environmentId, bound.payload, activeTemplate);
  }

  async function handleConfirmCreate() {
    if (
      !selectedDestination ||
      !targetHostConnected ||
      !resolvedModelSelection ||
      !validation.valid ||
      awaitingDigestRefresh
    ) {
      return;
    }
    setInlineError(null);

    // Case 1: Target computer does not have this template installed — never auto-switch computer.
    if (targetTemplateKnownMissing) {
      setRecovery({ kind: "not_installed" });
      return;
    }

    // Case 2: Template digest updated on target computer since form opened — reconcile & ask confirmation.
    if (
      liveTargetTemplate !== null &&
      liveTargetTemplate.digest !== activeTemplate.digest &&
      !rejectedDigests.has(liveTargetTemplate.digest)
    ) {
      const prevVersion = activeTemplate.version;
      const reconciled = reconcileTemplateFormState(liveTargetTemplate, {
        modeId,
        values,
        localFiles,
      });
      const reconciledValidation = validateTemplateForm({
        template: liveTargetTemplate,
        modeId: reconciled.modeId,
        values: reconciled.values,
        localFiles: reconciled.localFiles,
      });
      setActiveTemplate(liveTargetTemplate);
      setModeId(reconciled.modeId);
      setValues(reconciled.values);
      setLocalFiles(reconciled.localFiles);
      activeSubmissionRef.current = null;
      setRecovery({
        kind: "digest_changed",
        fromVersion: prevVersion,
        toVersion: liveTargetTemplate.version,
        awaitingRefresh: false,
        staleDigest: null,
        staleListRef: undefined,
      });
      if (!reconciledValidation.valid) {
        setStep("form");
      }
      return;
    }

    const templateForSubmit =
      liveTargetTemplate !== null && liveTargetTemplate.digest === activeTemplate.digest
        ? liveTargetTemplate
        : activeTemplate;
    const filesSignature = localFiles
      .map((item) => `${item.id}:${item.inputKey}:${item.sizeBytes}`)
      .join("|");

    // Upload local files ONLY after user confirms, strictly to the final chosen target computer.
    let uploadedAttachments: ReadonlyArray<OpenArtifactTemplateAttachmentRef>;
    const existingBound = activeSubmissionRef.current;
    if (
      existingBound &&
      existingBound.environmentId === targetEnvironmentId &&
      existingBound.projectId === selectedDestination.projectId &&
      existingBound.filesSignature === filesSignature &&
      existingBound.attachments.length === localFiles.length
    ) {
      uploadedAttachments = existingBound.attachments;
    } else if (localFiles.length > 0) {
      setRecovery({ kind: "uploading" });
      const controller = new AbortController();
      abortUploadRef.current = controller;
      try {
        uploadedAttachments = await uploadFiles({
          environmentId: targetEnvironmentId,
          files: localFiles,
          signal: controller.signal,
        });
        abortUploadRef.current = null;
        if (controller.signal.aborted || !mountedRef.current) {
          return;
        }
      } catch (cause) {
        abortUploadRef.current = null;
        if (controller.signal.aborted || !mountedRef.current) {
          return;
        }
        setRecovery({ kind: "idle" });
        setInlineError(
          cause instanceof Error && cause.message.trim()
            ? cause.message
            : gt`Could not upload local files. Your inputs are preserved; try again.`,
        );
        return;
      }
    } else {
      uploadedAttachments = [];
    }

    const submissionId =
      existingBound &&
      existingBound.environmentId === targetEnvironmentId &&
      existingBound.projectId === selectedDestination.projectId
        ? existingBound.submissionId
        : randomUUID();

    const payload: OpenArtifactTemplateSubmitInput = {
      submissionId,
      projectId: selectedDestination.projectId,
      modelSelection: resolvedModelSelection,
      templateId: templateForSubmit.id,
      templateUid: templateForSubmit.uid,
      templateVersion: templateForSubmit.version,
      templateDigest: templateForSubmit.digest,
      modeId,
      inputs: buildTemplateSubmitInputs(templateForSubmit, values),
      userNotes: userNotes.trim(),
      attachments: [...uploadedAttachments],
    };

    activeSubmissionRef.current = {
      submissionId,
      environmentId: targetEnvironmentId,
      projectId: selectedDestination.projectId,
      payload,
      attachments: uploadedAttachments,
      filesSignature,
    };

    await dispatchBoundSubmission(targetEnvironmentId, payload, templateForSubmit);
  }

  function handleRetryAfterEnded() {
    activeSubmissionRef.current = null;
    setRecovery({ kind: "idle" });
    setInlineError(null);
    setStep("form");
  }

  const canProceedToReview =
    validation.valid &&
    selectedDestination !== null &&
    targetHostConnected &&
    resolvedModelSelection !== null &&
    !awaitingDigestRefresh &&
    !isBusy;

  const destinationTriggerLabel = selectedDestination
    ? multiHost
      ? `${selectedDestination.environmentLabel} / ${selectedDestination.projectLabel}`
      : selectedDestination.projectLabel
    : gt`Select project`;

  const selectedModeObj =
    modeId !== null ? activeTemplate.modes.find((mode) => mode.id === modeId) : null;
  const selectedModeLabel = selectedModeObj
    ? resolveTemplateModeLabel(selectedModeObj, activeTemplate.i18n, locale)
    : null;

  const selectedModelDisplay = (() => {
    if (!resolvedModelSelection) return gt`No model selected`;
    const entry = instanceEntries.find(
      (item) => item.instanceId === resolvedModelSelection.instanceId,
    );
    const modelMeta = entry?.models.find((m) => m.slug === resolvedModelSelection.model);
    return modelMeta?.name ?? resolvedModelSelection.model;
  })();

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isBusy) {
          abortUploadRef.current?.abort();
          onClose();
        }
      }}
    >
      <DialogPopup className="max-w-xl" showCloseButton={!isBusy}>
        {/* Minimal header: icon + localized template name + version only */}
        <DialogHeader>
          <div className="flex items-center gap-2.5 pr-8">
            <TemplateIcon
              dataUrl={activeTemplate.cachedIconDataUrl}
              base={activeTemplate.base}
              size="sm"
            />
            <DialogTitle className="min-w-0">
              <span className="block truncate">{displayText.name}</span>
            </DialogTitle>
            <Badge variant="secondary" className="shrink-0">
              <span className="font-mono">v{activeTemplate.version}</span>
            </Badge>
          </div>
        </DialogHeader>

        <DialogPanel>
          {step === "form" ? (
            <div className="flex flex-col gap-5">
              {awaitingDigestRefresh ? (
                <div
                  role="status"
                  data-template-recovery="digest_changed"
                  className="flex items-start gap-2 rounded-lg bg-warning/8 p-3 text-xs text-warning-foreground dark:bg-warning/16"
                >
                  <Spinner className="mt-0.5 shrink-0" />
                  <p className="min-w-0 leading-relaxed">
                    {gt`Loading the latest template options (v${{ to: recovery.toVersion }}) before confirmation…`}
                  </p>
                </div>
              ) : null}

              {!targetHostConnected ? (
                <div
                  role="alert"
                  data-template-host-disconnected=""
                  className="flex items-start gap-2 rounded-lg bg-warning/8 p-3 text-xs text-warning-foreground dark:bg-warning/16"
                >
                  <AlertTriangleIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                  <p className="min-w-0 leading-relaxed">
                    {gt`${{ host: targetEnvironmentLabel }} is currently offline. Reconnect to send there, or select another connected computer below.`}
                  </p>
                </div>
              ) : null}

              {recovery.kind === "digest_changed" && !recovery.awaitingRefresh ? (
                <div
                  role="status"
                  data-template-recovery="digest_changed"
                  className="flex items-start gap-2.5 rounded-lg bg-warning/8 p-3 text-xs text-warning-foreground dark:bg-warning/16"
                >
                  <AlertTriangleIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                  <p className="min-w-0 leading-relaxed">
                    {gt`Template updated from v${{ from: recovery.fromVersion }} to v${{ to: recovery.toVersion }}. Review the updated fields below before continuing.`}
                  </p>
                </div>
              ) : null}

              {/* Primary input section (full width) */}
              {activeTemplate.modes.length > 0 ? (
                <TemplateModePicker
                  modes={activeTemplate.modes}
                  i18n={activeTemplate.i18n}
                  locale={locale}
                  value={modeId}
                  onChange={setModeId}
                />
              ) : null}

              {primaryFields.map((field) => (
                <TemplatePrimaryField
                  key={field.id}
                  field={field}
                  i18n={activeTemplate.i18n}
                  locale={locale}
                  value={values[field.id]}
                  files={localFiles.filter((file) => file.inputKey === field.id)}
                  onChange={(nextValue) =>
                    setValues((prev) => ({ ...prev, [field.id]: nextValue }))
                  }
                  onAddFiles={(fileList) => handleAddFiles(field.id, fileList)}
                  onRemoveFile={handleRemoveFile}
                />
              ))}

              {/* Settings-style flat Template options section (hidden if no optional secondary fields) */}
              {optionFields.length > 0 ? (
                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-medium text-muted-foreground">
                    <T>Template options</T>
                  </h3>
                  <div
                    data-template-options-block=""
                    className="flex flex-col gap-1 rounded-lg border border-border/60 py-1.5"
                  >
                    {optionFields.map((field) => (
                      <TemplateOptionRow
                        key={field.id}
                        field={field}
                        i18n={activeTemplate.i18n}
                        locale={locale}
                        value={values[field.id]}
                        onChange={(nextValue) =>
                          setValues((prev) => ({ ...prev, [field.id]: nextValue }))
                        }
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {/* Optional compact Extra notes */}
              <div className="space-y-1.5">
                <Label htmlFor="template-use-extra-notes">
                  <T>Extra instructions (optional)</T>
                </Label>
                <Textarea
                  id="template-use-extra-notes"
                  size="sm"
                  rows={2}
                  value={userNotes}
                  onChange={(event) => setUserNotes(event.target.value)}
                  placeholder={gt`Any additional preferences or constraints…`}
                  maxLength={16_000}
                />
              </div>

              {inlineError ? (
                <p role="alert" className="text-xs text-destructive-foreground">
                  {inlineError}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-4" data-template-review-step="">
              {/* Recovery state 1: Target computer does not have template installed */}
              {recovery.kind === "not_installed" ? (
                <div
                  role="alert"
                  data-template-recovery="not_installed"
                  className="flex flex-col gap-2.5 rounded-lg bg-warning/8 p-3.5 text-warning-foreground dark:bg-warning/16"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangleIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium">
                        {gt`"${{ name: displayText.name }}" is not installed on ${{ host: targetEnvironmentLabel }}`}
                      </p>
                      <p className="text-xs leading-relaxed opacity-90">
                        <T>
                          Bottega never switches computers automatically. Your inputs and files are
                          preserved. Install this template on that computer, or go back to pick a
                          different computer.
                        </T>
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <Button type="button" size="sm" onClick={handleGoInstallOnTarget}>
                      {gt`Install on ${{ host: targetEnvironmentLabel }}`}
                    </Button>
                  </div>
                </div>
              ) : null}

              {/* Recovery state 2: Template digest changed on target host */}
              {recovery.kind === "digest_changed" ? (
                <div
                  role="status"
                  data-template-recovery="digest_changed"
                  className="flex items-start gap-2.5 rounded-lg bg-warning/8 p-3.5 text-warning-foreground dark:bg-warning/16"
                >
                  {recovery.awaitingRefresh ? (
                    <Spinner className="mt-0.5 shrink-0" />
                  ) : (
                    <AlertTriangleIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                  )}
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium">
                      <T>Template updated on this computer</T>
                    </p>
                    <p className="text-xs leading-relaxed opacity-90">
                      {recovery.awaitingRefresh
                        ? gt`Loading the latest template options (v${{ to: recovery.toVersion }}) before confirmation…`
                        : gt`Refreshed from v${{ from: recovery.fromVersion }} to v${{ to: recovery.toVersion }}. Your inputs and local files were kept; review the details below and confirm again.`}
                    </p>
                  </div>
                </div>
              ) : null}

              {/* Recovery state 3: Two-stage in-progress / reconnect recovery */}
              {recovery.kind === "in_progress" ? (
                <div
                  role="status"
                  data-template-recovery="in_progress"
                  className="flex flex-col gap-2.5 rounded-lg bg-info/8 p-3.5 text-info-foreground dark:bg-info/16"
                >
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <Spinner />
                    {recovery.phase === "launching" ? (
                      <T>Starting conversation and sending template inputs…</T>
                    ) : recovery.phase === "message_accepted" ? (
                      <T>Message accepted. Waiting for artifact creation…</T>
                    ) : (
                      <T>Checking submission status on original computer…</T>
                    )}
                  </div>
                  {recovery.message ? (
                    <p className="text-xs leading-relaxed opacity-90">{recovery.message}</p>
                  ) : null}
                  {!activeProgressConnected ? (
                    <p
                      data-template-recovery-offline=""
                      className="text-xs leading-relaxed opacity-90"
                    >
                      {gt`Waiting for ${{ host: targetEnvironmentLabel }} to reconnect. Go back to explicitly choose another computer and review again.`}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={checkingStatus || !activeProgressConnected}
                      onClick={() =>
                        handleCheckStatusClick(recovery.environmentId, recovery.submissionId)
                      }
                    >
                      <RefreshCwIcon
                        aria-hidden
                        className={cn("size-3.5", checkingStatus && "animate-spin")}
                      />
                      <T>Check status</T>
                    </Button>
                    {recovery.phase === "reconnecting" && recovery.threadId === null ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={!activeProgressConnected}
                        onClick={() => void handleRetryBoundSubmission()}
                      >
                        <T>Retry with same request</T>
                      </Button>
                    ) : null}
                    {recovery.threadId ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          navigateToArtifactOrThread(
                            recovery.environmentId,
                            recovery.threadId!,
                            null,
                          )
                        }
                      >
                        <T>Open thread</T>
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {/* Recovery state 4: Ended without artifact */}
              {recovery.kind === "ended_without_artifact" ? (
                <div
                  role="alert"
                  data-template-recovery="ended_without_artifact"
                  className="flex flex-col gap-2.5 rounded-lg bg-destructive/8 p-3.5 text-destructive-foreground dark:bg-destructive/16"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangleIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium">
                        <T>Run ended without creating an artifact</T>
                      </p>
                      <p className="text-xs leading-relaxed opacity-90">
                        {recovery.reason ||
                          gt`Your inputs and local files are still here so you can retry or inspect the thread.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <Button type="button" size="sm" onClick={handleRetryAfterEnded}>
                      <T>Retry with saved inputs</T>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        navigateToArtifactOrThread(recovery.environmentId, recovery.threadId, null)
                      }
                    >
                      <T>Open thread</T>
                    </Button>
                  </div>
                </div>
              ) : null}

              {/* Review summary */}
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
                <dt className="text-muted-foreground">
                  <T>Computer</T>
                </dt>
                <dd className="min-w-0 truncate text-foreground">{targetEnvironmentLabel}</dd>

                <dt className="text-muted-foreground">
                  <T>Project</T>
                </dt>
                <dd className="min-w-0 truncate text-foreground">
                  {selectedDestination?.projectLabel ?? "-"}
                </dd>

                <dt className="text-muted-foreground">
                  <T>Model</T>
                </dt>
                <dd className="min-w-0 truncate text-foreground">{selectedModelDisplay}</dd>

                {selectedModeLabel ? (
                  <>
                    <dt className="text-muted-foreground">
                      <T>Creation mode</T>
                    </dt>
                    <dd className="text-foreground">{selectedModeLabel}</dd>
                  </>
                ) : null}

                {activeTemplate.inputs.map((field) => {
                  const fieldCopy = resolveTemplateFieldCopy(field, activeTemplate.i18n, locale);
                  const rawValue =
                    field.lockedValue !== undefined ? field.lockedValue : values[field.id];
                  const rendered =
                    typeof rawValue === "boolean"
                      ? rawValue
                        ? gt`On`
                        : gt`Off`
                      : typeof rawValue === "string" && rawValue.trim().length > 0
                        ? field.type === "select"
                          ? resolveTemplateOptionLabel(
                              field,
                              rawValue.trim(),
                              activeTemplate.i18n,
                              locale,
                            )
                          : rawValue.trim()
                        : field.type === "select"
                          ? gt`Auto`
                          : null;
                  if (rendered === null) return null;
                  return (
                    <div key={field.id} className="contents">
                      <dt className="text-muted-foreground">{fieldCopy.label}</dt>
                      <dd className="line-clamp-3 min-w-0 wrap-anywhere text-foreground">
                        {rendered}
                      </dd>
                    </div>
                  );
                })}

                {userNotes.trim() ? (
                  <>
                    <dt className="text-muted-foreground">
                      <T>Extra instructions</T>
                    </dt>
                    <dd className="line-clamp-3 min-w-0 wrap-anywhere text-foreground">
                      {userNotes.trim()}
                    </dd>
                  </>
                ) : null}
              </dl>

              {localFiles.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    <T>Local files to upload on confirm</T>
                  </p>
                  <ul className="flex flex-col gap-1">
                    {localFiles.map((file) => (
                      <li
                        key={file.id}
                        className="flex items-center gap-2 rounded-md bg-muted/50 px-2.5 py-1.5 text-xs text-foreground"
                      >
                        <FileTextIcon
                          aria-hidden
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                        <span className="min-w-0 flex-1 truncate">{file.name}</span>
                        <span className="shrink-0 font-mono text-muted-foreground">
                          {formatAttachmentSize(file.sizeBytes, translate, locale)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <p className="text-xs leading-relaxed text-muted-foreground">
                <T>
                  Your materials and files are uploaded only to the selected computer and sent to
                  your chosen model, never to the template marketplace.
                </T>
              </p>

              {inlineError ? (
                <p role="alert" className="text-xs text-destructive-foreground">
                  {inlineError}
                </p>
              ) : null}
            </div>
          )}
        </DialogPanel>

        {/* Bottom single-row Composer-style action bar */}
        <DialogFooter className="flex-row flex-nowrap items-center justify-between sm:justify-between">
          {step === "form" ? (
            <>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                {/* Borderless ghost target computer / project picker */}
                <Select
                  value={selectedDestination?.value ?? null}
                  onValueChange={handleDestinationChange}
                  disabled={destinationOptions.length === 0 || isBusy}
                >
                  <ComposerSelectControl
                    size="sm"
                    aria-label={gt`Target computer and project`}
                    data-template-destination-picker=""
                    className="max-w-52 justify-start"
                  >
                    {multiHost ? (
                      <EnvironmentMachineIcon
                        aria-hidden
                        kind={machines.get(targetEnvironmentId) ?? "server"}
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    ) : (
                      <FolderIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <SelectValue className="min-w-0">
                      <span className="block truncate">{destinationTriggerLabel}</span>
                    </SelectValue>
                    <ChevronDownIcon
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted-foreground opacity-70"
                    />
                  </ComposerSelectControl>
                  <SelectPopup align="start" alignItemWithTrigger={false}>
                    {connectedWritableHosts.map((host) => {
                      const hostOpts = destinationOptions.filter(
                        (opt) => opt.environmentId === host.environmentId,
                      );
                      if (hostOpts.length === 0) return null;
                      return multiHost ? (
                        <SelectGroup key={host.environmentId}>
                          <SelectGroupLabel>{host.label}</SelectGroupLabel>
                          {hostOpts.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.projectLabel}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ) : (
                        hostOpts.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.projectLabel}
                          </SelectItem>
                        ))
                      );
                    })}
                  </SelectPopup>
                </Select>

                {/* Borderless ghost execution model picker */}
                <ProviderModelPicker
                  environmentId={targetEnvironmentId}
                  workspaceCwd={selectedDestination?.workspaceRoot ?? null}
                  activeInstanceId={activeInstanceId}
                  model={activeModel}
                  lockedProvider={null}
                  instanceEntries={instanceEntries}
                  modelOptionsByInstance={modelOptionsByInstance}
                  size="sm"
                  showChevron
                  disabled={instanceEntries.length === 0 || isBusy}
                  onInstanceModelChange={(instanceId, model) => {
                    setExplicitModelByEnv((prev) => ({
                      ...prev,
                      [targetEnvironmentId]: createModelSelection(instanceId, model),
                    }));
                  }}
                />
              </div>

              <Button type="button" disabled={!canProceedToReview} onClick={handleNextReview}>
                <T>Next: Review</T>
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={isBusy}
                onClick={() => {
                  setStep("form");
                  setInlineError(null);
                  if (recovery.kind !== "in_progress" && !awaitingDigestRefresh) {
                    setRecovery({ kind: "idle" });
                  }
                }}
              >
                <ArrowLeftIcon aria-hidden className="size-4" />
                <T>Back</T>
              </Button>

              {recovery.kind !== "not_installed" &&
              recovery.kind !== "in_progress" &&
              recovery.kind !== "ended_without_artifact" ? (
                <Button
                  type="button"
                  disabled={
                    isBusy ||
                    awaitingDigestRefresh ||
                    !validation.valid ||
                    !selectedDestination ||
                    !targetHostConnected ||
                    !resolvedModelSelection
                  }
                  onClick={() => void handleConfirmCreate()}
                >
                  {recovery.kind === "uploading" || awaitingDigestRefresh ? <Spinner /> : null}
                  <T>Confirm & create</T>
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogPopup>

      {installDialogOpen ? (
        <TemplateInstallDialog
          target={{
            kind: "install",
            environmentId: targetEnvironmentId,
            environmentLabel: targetEnvironmentLabel,
            entryKey: `${activeTemplate.id}@open-artifacts`,
            displayName: displayText.name,
            version: activeTemplate.version,
            base: activeTemplate.base,
            repo: "openartifactsai/open-artifacts-templates",
          }}
          onClose={() => setInstallDialogOpen(false)}
          onInstalled={(installedRecord) => {
            setInstallDialogOpen(false);
            submissionEnv.refreshInstalled(targetEnvironmentId);
            const reconciled = reconcileTemplateFormState(installedRecord, {
              modeId,
              values,
              localFiles,
            });
            const reconciledValidation = validateTemplateForm({
              template: installedRecord,
              modeId: reconciled.modeId,
              values: reconciled.values,
              localFiles: reconciled.localFiles,
            });
            setActiveTemplate(installedRecord);
            setModeId(reconciled.modeId);
            setValues(reconciled.values);
            setLocalFiles(reconciled.localFiles);
            activeSubmissionRef.current = null;
            setRecovery({ kind: "idle" });
            if (!reconciledValidation.valid) {
              setStep("form");
            }
          }}
        />
      ) : null}
    </Dialog>
  );
}

function TemplateModePicker({
  modes,
  i18n,
  locale,
  value,
  onChange,
}: {
  readonly modes: InstalledTemplateRecord["modes"];
  readonly i18n: InstalledTemplateRecord["i18n"];
  readonly locale: string;
  readonly value: string | null;
  readonly onChange: (modeId: string) => void;
}) {
  const gt = useGT();
  const labelId = useId();

  if (modes.length > 4) {
    const selectedMode = modes.find((mode) => mode.id === value) ?? null;
    return (
      <div className="space-y-1.5">
        <Label htmlFor={labelId}>
          <T>Creation mode</T>
        </Label>
        <Select
          value={value}
          onValueChange={(next) => {
            if (next) onChange(next);
          }}
        >
          <SelectTrigger id={labelId}>
            <SelectValue placeholder={gt`Choose a creation mode`}>
              {selectedMode ? resolveTemplateModeLabel(selectedMode, i18n, locale) : null}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            {modes.map((mode) => (
              <SelectItem key={mode.id} value={mode.id}>
                {resolveTemplateModeLabel(mode, i18n, locale)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Label id={labelId}>
        <T>Creation mode</T>
      </Label>
      <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-1.5">
        {modes.map((mode) => {
          const checked = value === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              role="radio"
              aria-checked={checked}
              data-template-mode={mode.id}
              onClick={() => onChange(mode.id)}
              className={cn(
                "min-h-8 cursor-pointer rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                checked
                  ? "border-foreground bg-muted text-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              {resolveTemplateModeLabel(mode, i18n, locale)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TemplatePrimaryField({
  field,
  i18n,
  locale,
  value,
  files,
  onChange,
  onAddFiles,
  onRemoveFile,
}: {
  readonly field: OpenArtifactTemplateInputField;
  readonly i18n: InstalledTemplateRecord["i18n"];
  readonly locale: string;
  readonly value: string | boolean | undefined;
  readonly files: ReadonlyArray<TemplateLocalFile>;
  readonly onChange: (next: string | boolean) => void;
  readonly onAddFiles: (files: FileList | null) => void;
  readonly onRemoveFile: (fileId: string) => void;
}) {
  const gt = useGT();
  const translate = useMessages();
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const copy = resolveTemplateFieldCopy(field, i18n, locale);
  const stringValue = typeof value === "string" ? value : "";
  const isLocked = field.lockedValue !== undefined;

  if (field.type === "source" || field.type === "files") {
    return (
      <div className="space-y-2">
        <Label htmlFor={inputId}>
          {copy.label}
          {field.required ? (
            <span aria-hidden className="ms-0.5 text-destructive">
              *
            </span>
          ) : null}
        </Label>
        {field.type === "source" ? (
          <Textarea
            id={inputId}
            rows={3}
            value={stringValue}
            onChange={(event) => onChange(event.target.value)}
            placeholder={copy.placeholder}
          />
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            id={field.type === "files" ? inputId : undefined}
            type="file"
            multiple
            className="sr-only"
            aria-label={gt`Attach local files for ${{ field: copy.label }}`}
            onChange={(event) => {
              onAddFiles(event.currentTarget.files);
              event.currentTarget.value = "";
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <PaperclipIcon aria-hidden className="size-3.5" />
            <T>Attach local file</T>
          </Button>
          <span className="text-xs text-muted-foreground">
            <T>Kept on this device only. Nothing uploads until you confirm.</T>
          </span>
        </div>
        {files.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {files.map((file) => (
              <li
                key={file.id}
                className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs text-foreground"
              >
                <FileTextIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="max-w-44 truncate">{file.name}</span>
                <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                  {formatAttachmentSize(file.sizeBytes, translate, locale)}
                </span>
                <button
                  type="button"
                  aria-label={gt`Remove ${{ name: file.name }}`}
                  onClick={() => onRemoveFile(file.id)}
                  className="inline-flex size-4 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground"
                >
                  <XIcon aria-hidden className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {copy.help ? <p className="text-xs text-muted-foreground">{copy.help}</p> : null}
      </div>
    );
  }

  if (field.type === "longtext") {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={inputId}>
          {copy.label}
          {field.required ? (
            <span aria-hidden className="ms-0.5 text-destructive">
              *
            </span>
          ) : null}
        </Label>
        <Textarea
          id={inputId}
          rows={3}
          value={stringValue}
          disabled={isLocked}
          onChange={(event) => onChange(event.target.value)}
          placeholder={copy.placeholder}
        />
        {copy.help ? <p className="text-xs text-muted-foreground">{copy.help}</p> : null}
      </div>
    );
  }

  if (field.type === "select") {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={inputId}>
          {copy.label}
          {field.required ? (
            <span aria-hidden className="ms-0.5 text-destructive">
              *
            </span>
          ) : null}
        </Label>
        {isLocked ? (
          <LockedFieldValue field={field} i18n={i18n} locale={locale} />
        ) : (
          <Select
            value={stringValue || AUTO_SELECT_VALUE}
            onValueChange={(next) => onChange(next === AUTO_SELECT_VALUE || !next ? "" : next)}
          >
            <SelectTrigger id={inputId}>
              <SelectValue>
                {stringValue
                  ? resolveTemplateOptionLabel(field, stringValue, i18n, locale)
                  : gt`Auto`}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false}>
              {!field.required && field.default === undefined ? (
                <SelectItem value={AUTO_SELECT_VALUE}>
                  <T>Auto</T>
                </SelectItem>
              ) : null}
              {(field.options ?? []).map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {resolveTemplateOptionLabel(field, opt, i18n, locale)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        )}
        {field.lockedReason || copy.help ? (
          <p className="text-xs text-muted-foreground">{field.lockedReason ?? copy.help}</p>
        ) : null}
      </div>
    );
  }

  if (field.type === "boolean") {
    return (
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <Label htmlFor={inputId}>{copy.label}</Label>
          {copy.help ? <p className="mt-0.5 text-xs text-muted-foreground">{copy.help}</p> : null}
        </div>
        <Switch
          id={inputId}
          checked={Boolean(value)}
          disabled={isLocked}
          onCheckedChange={(checked) => onChange(checked)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={inputId}>
        {copy.label}
        {field.required ? (
          <span aria-hidden className="ms-0.5 text-destructive">
            *
          </span>
        ) : null}
      </Label>
      <Input
        id={inputId}
        type={field.type === "url" ? "url" : "text"}
        value={stringValue}
        disabled={isLocked}
        onChange={(event) => onChange(event.target.value)}
        placeholder={copy.placeholder}
      />
      {copy.help ? <p className="text-xs text-muted-foreground">{copy.help}</p> : null}
    </div>
  );
}

function LockedFieldValue({
  field,
  i18n,
  locale,
}: {
  readonly field: OpenArtifactTemplateInputField;
  readonly i18n: InstalledTemplateRecord["i18n"];
  readonly locale: string;
}) {
  const gt = useGT();
  const displayValue =
    typeof field.lockedValue === "boolean"
      ? field.lockedValue
        ? gt`On`
        : gt`Off`
      : field.type === "select" && typeof field.lockedValue === "string"
        ? resolveTemplateOptionLabel(field, field.lockedValue, i18n, locale)
        : String(field.lockedValue ?? "");

  return (
    <div
      data-template-field-locked={field.id}
      className="inline-flex items-center gap-1.5 text-sm text-foreground"
    >
      <LockIcon aria-hidden className="size-3.5 text-muted-foreground" />
      <span>{displayValue}</span>
      <Badge variant="warning" size="sm">
        <T>Auto-fallback</T>
      </Badge>
    </div>
  );
}

function TemplateOptionRow({
  field,
  i18n,
  locale,
  value,
  onChange,
}: {
  readonly field: OpenArtifactTemplateInputField;
  readonly i18n: InstalledTemplateRecord["i18n"];
  readonly locale: string;
  readonly value: string | boolean | undefined;
  readonly onChange: (next: string | boolean) => void;
}) {
  const gt = useGT();
  const inputId = useId();
  const copy = resolveTemplateFieldCopy(field, i18n, locale);
  const stringValue = typeof value === "string" ? value : "";
  const isLocked = field.lockedValue !== undefined;
  const subline = isLocked ? (field.lockedReason ?? copy.help) : copy.help;

  return (
    <div className="flex items-center justify-between gap-4 px-3.5 py-2">
      <div className="min-w-0 flex-1">
        <Label htmlFor={inputId}>{copy.label}</Label>
        {subline ? (
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{subline}</p>
        ) : null}
      </div>

      <div className="shrink-0">
        {isLocked ? (
          <LockedFieldValue field={field} i18n={i18n} locale={locale} />
        ) : field.type === "boolean" ? (
          <Switch
            id={inputId}
            checked={Boolean(value)}
            onCheckedChange={(checked) => onChange(checked)}
          />
        ) : field.type === "select" ? (
          <Select
            value={stringValue || AUTO_SELECT_VALUE}
            onValueChange={(next) => onChange(next === AUTO_SELECT_VALUE || !next ? "" : next)}
          >
            <SelectTrigger id={inputId} className="w-40 sm:w-44">
              <SelectValue>
                {stringValue
                  ? resolveTemplateOptionLabel(field, stringValue, i18n, locale)
                  : gt`Auto`}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {field.default === undefined ? (
                <SelectItem value={AUTO_SELECT_VALUE}>
                  <T>Auto</T>
                </SelectItem>
              ) : null}
              {(field.options ?? []).map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {resolveTemplateOptionLabel(field, opt, i18n, locale)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : (
          <Input
            id={inputId}
            type={field.type === "url" ? "url" : "text"}
            value={stringValue}
            onChange={(event) => onChange(event.target.value)}
            placeholder={copy.placeholder}
            className="w-40 sm:w-48"
          />
        )}
      </div>
    </div>
  );
}
