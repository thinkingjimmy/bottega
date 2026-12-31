/**
 * [INPUT]: Selected InstalledTemplateRecord, connected Space projects, host labels, operable scopes, and close/thread-open callbacks.
 * [OUTPUT]: Mobile F2-D two-step template creation bottom sheet with schema-driven primary inputs, flat Settings-style Template options, local in-memory file attachments (0 bytes uploaded until final confirm), cross-host switching guards, and digest/reconnect/ended_without_artifact recovery.
 * [POS]: Opened from SpaceCreateSheet when tapping an installed Open Artifact template.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledTemplateRecord,
  OpenArtifactTemplateAttachmentRef,
} from "@t3tools/contracts/bottega";
import { ChatAttachmentId } from "@t3tools/contracts/chatAttachment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerConfig } from "@t3tools/contracts/server";
import { imageMimeType } from "@t3tools/shared/image";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Atom from "effect/reactivity/Atom";
import { msg, useGT, useLocale, useMessages, type M } from "gt-react-native";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { Keyboard, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { KeyboardAvoidingView, useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { KeyboardSheetBody } from "../../../components/ui/KeyboardSheetBody";
import { Sheet } from "../../../components/ui/Sheet";
import { ThemedSwitch } from "../../../components/ui/ThemedSwitch";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useFormattingLocale } from "../../../i18n/formattingLocale";
import { aiSharing } from "../privacy/aiSharing";
import { sharingGuard } from "../privacy/requestDraftSharing";
import { uploadComposerAttachment } from "../../../lib/attachmentUpload";
import {
  isComposerImageAttachment,
  pickComposerFiles,
  pickComposerMedia,
  removePersistedComposerAttachmentFile,
} from "../../../lib/composerImages";
import {
  buildModelOptions,
  groupByProvider,
  isModelSelectionUnavailable,
  resolveNewTaskModelSelection,
  serverConfigForCwd,
  type ModelOption,
} from "../../../lib/modelOptions";
import { uuidv4 } from "../../../lib/uuid";
import { useEnvironments } from "../../../state/environments";
import { serverEnvironment } from "../../../state/server";
import { useSpaceLabels } from "./SpaceLabels";
import { SpaceTemplateIcon } from "./SpaceTemplateIcon";
import {
  fetchSpaceTemplateSubmissionStatus,
  refreshInstalledTemplates,
  spaceInstalledTemplatesCatalogAtom,
  submitSpaceTemplate,
} from "./spaceAdapter";
import {
  buildInitialTemplateFormValues,
  buildTemplateSubmitInput,
  classifyTemplateSubmitError,
  decideSubmissionRecovery,
  formatTemplateDestinationLabel,
  prepareLocalAttachmentForTargetUpload,
  reconcileTemplateFormValues,
  resolveLocalizedTemplate,
  resolveTargetTemplateAvailability,
  summarizeTemplateReviewOptions,
  switchTemplateTargetProject,
  validateTemplateForm,
  type LocalizedTemplateInputField,
  type TemplateCrossHostDraftState,
  type TemplateLocalAttachment,
} from "./spaceTemplateForm.logic";
import type { SpaceProjectOption } from "./spaceTypes";

const NULL_SERVER_CONFIG_ATOM = Atom.make<ServerConfig | null>(null);

type SheetSubView =
  | { readonly kind: "form" }
  | { readonly kind: "review" }
  | { readonly kind: "target-picker" }
  | { readonly kind: "model-picker" }
  | { readonly kind: "mode-picker" }
  | { readonly kind: "select-picker"; readonly fieldId: string };

interface PendingRecoveryState {
  readonly environmentId: EnvironmentId;
  readonly submissionId: string;
  readonly message: string;
}

interface EndedWithoutArtifactState {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly reason: string;
}

export interface SpaceUseTemplateSheetProps {
  readonly open: boolean;
  readonly initialTemplate: InstalledTemplateRecord | null;
  readonly initialEnvironmentId: EnvironmentId | null;
  readonly initialProjectKey: string | null;
  readonly projects: readonly SpaceProjectOption[];
  readonly deviceLabels: ReadonlyMap<EnvironmentId, string>;
  readonly operableEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly onClose: () => void;
  readonly onOpenThread: (input: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
  }) => void;
}

function resolveInitialProject(
  projects: readonly SpaceProjectOption[],
  initialEnvironmentId: EnvironmentId | null,
  initialProjectKey: string | null,
): SpaceProjectOption | null {
  if (initialProjectKey) {
    const exact = projects.find((project) => project.key === initialProjectKey);
    if (exact) return exact;
  }
  if (initialEnvironmentId) {
    const sameHost = projects.find((project) => project.environmentId === initialEnvironmentId);
    if (sameHost) return sameHost;
  }
  return projects[0] ?? null;
}

async function pickLocalAttachmentsForTemplate(input: {
  readonly source: "files" | "photos";
  readonly existingCount: number;
  readonly maxBytes: number | undefined;
}) {
  if (input.source === "files") {
    const picked = await pickComposerFiles({
      existingCount: input.existingCount,
      ...(input.maxBytes !== undefined ? { maxBytes: input.maxBytes } : {}),
    });
    return { attachments: picked.files, error: picked.error };
  }
  const picked = await pickComposerMedia({
    existingCount: input.existingCount,
    source: "library",
  });
  return { attachments: picked.attachments, error: picked.error };
}

async function uploadTemplateAttachmentsForTarget(input: {
  readonly privacyDenial: () => string | null;
  readonly targetEnvId: EnvironmentId;
  readonly localAttachments: readonly TemplateLocalAttachment[];
  readonly resolveMessage: M;
}): Promise<
  | {
      readonly ok: true;
      readonly uploadedRefs: readonly OpenArtifactTemplateAttachmentRef[];
      readonly updatedLocalAttachments: readonly TemplateLocalAttachment[];
    }
  | { readonly ok: false; readonly errorMessage: string }
> {
  const uploadedRefs: OpenArtifactTemplateAttachmentRef[] = [];
  const updatedLocalAttachments: TemplateLocalAttachment[] = [...input.localAttachments];

  for (let index = 0; index < updatedLocalAttachments.length; index += 1) {
    const denied = input.privacyDenial();
    if (denied) return { ok: false, errorMessage: denied };
    const local = updatedLocalAttachments[index]!;
    const prepared = prepareLocalAttachmentForTargetUpload(local, input.targetEnvId);
    const exit = await Effect.runPromiseExit(uploadComposerAttachment(input.targetEnvId, prepared));
    if (Exit.isFailure(exit)) {
      const squashed = Cause.squash(exit.cause);
      const failureCause =
        typeof squashed === "object" && squashed !== null && "cause" in squashed
          ? (squashed as { readonly cause?: unknown }).cause
          : squashed;
      return {
        ok: false,
        errorMessage:
          errorDisplayMessage(failureCause, input.resolveMessage) ??
          errorDisplayMessage(squashed, input.resolveMessage) ??
          input.resolveMessage(msg`Could not upload "${{ name: local.attachment.name }}".`),
      };
    }
    const uploadedId = exit.value;
    updatedLocalAttachments[index] = {
      ...local,
      attachment: {
        ...prepared,
        uploadedAttachmentId: uploadedId,
        uploadEnvironmentId: input.targetEnvId,
      },
    };
    const isImage = isComposerImageAttachment(prepared);
    const wireMimeType = isImage
      ? (imageMimeType(prepared) ?? prepared.mimeType)
      : prepared.mimeType;
    uploadedRefs.push({
      inputKey: local.inputKey,
      id: ChatAttachmentId.make(uploadedId),
      type: isImage ? "image" : "file",
      name: prepared.name,
      mimeType: wireMimeType,
      sizeBytes: prepared.sizeBytes,
    });
  }

  return { ok: true, uploadedRefs, updatedLocalAttachments };
}

async function runTemplateSubmissionRequest(input: {
  readonly environmentId: EnvironmentId;
  readonly payload: ReturnType<typeof buildTemplateSubmitInput>;
}): Promise<
  | { readonly ok: true; readonly result: Awaited<ReturnType<typeof submitSpaceTemplate>> }
  | { readonly ok: false; readonly error: unknown }
> {
  try {
    const result = await submitSpaceTemplate(input);
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error };
  }
}

async function runTemplateSubmissionStatusQuery(input: {
  readonly environmentId: EnvironmentId;
  readonly submissionId: string;
}): Promise<
  | {
      readonly ok: true;
      readonly status: Awaited<ReturnType<typeof fetchSpaceTemplateSubmissionStatus>>;
    }
  | { readonly ok: false; readonly error: unknown }
> {
  try {
    const status = await fetchSpaceTemplateSubmissionStatus(input);
    return { ok: true, status };
  } catch (error) {
    return { ok: false, error };
  }
}

export function SpaceUseTemplateSheet(props: SpaceUseTemplateSheetProps) {
  if (!props.open || !props.initialTemplate) return null;
  return <SpaceUseTemplateSheetBody {...props} initialTemplate={props.initialTemplate} />;
}

function SpaceUseTemplateSheetBody(
  props: SpaceUseTemplateSheetProps & { readonly initialTemplate: InstalledTemplateRecord },
) {
  const gt = useGT();
  const locale = useLocale();
  const formattingLocale = useFormattingLocale();
  const messages = useMessages();
  const { colorScheme, colors } = useControlTheme();
  const { kindLabel } = useSpaceLabels();
  const isDark = colorScheme === "dark";

  const installedCatalog = useAtomValue(spaceInstalledTemplatesCatalogAtom);
  const { environments } = useEnvironments();

  const initialProject = resolveInitialProject(
    props.projects,
    props.initialEnvironmentId,
    props.initialProjectKey,
  );
  const initialEnvId = initialProject?.environmentId ?? props.initialEnvironmentId;

  const [draft, setDraft] = useState<TemplateCrossHostDraftState>(() => ({
    targetEnvironmentId: initialEnvId,
    targetProjectKey: initialProject?.key ?? null,
    modelSelection: null,
    values: buildInitialTemplateFormValues(props.initialTemplate),
    localAttachments: [],
    submissionId: uuidv4(),
    submittedEnvironmentId: null,
  }));
  const [subView, setSubView] = useState<SheetSubView>({ kind: "form" });
  const [pickingFilesForKey, setPickingFilesForKey] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const [digestNotice, setDigestNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [pendingRecovery, setPendingRecovery] = useState<PendingRecoveryState | null>(null);
  const [endedWithoutArtifact, setEndedWithoutArtifact] =
    useState<EndedWithoutArtifactState | null>(null);
  const [inProgressSubmission, setInProgressSubmission] = useState<{
    readonly environmentId: EnvironmentId;
    readonly submissionId: string;
    readonly threadId: ThreadId;
    readonly phase: "launching" | "message_accepted";
  } | null>(null);

  const inFlightRef = useRef(false);
  const lastSeenDigestRef = useRef(props.initialTemplate.digest);
  const [stagedFileUris] = useState(() => new Set<string>());

  const cleanupStagedFiles = () => {
    if (stagedFileUris.size === 0) return;
    const uris = [...stagedFileUris];
    stagedFileUris.clear();
    for (const uri of uris) {
      void removePersistedComposerAttachmentFile(uri);
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cleans up temporary local attachment copies owned by this sheet when it unmounts
  useEffect(() => {
    return () => {
      if (stagedFileUris.size === 0) return;
      const uris = [...stagedFileUris];
      stagedFileUris.clear();
      for (const uri of uris) {
        void removePersistedComposerAttachmentFile(uri);
      }
    };
  }, [stagedFileUris]);

  const selectedProject = draft.targetProjectKey
    ? (props.projects.find((project) => project.key === draft.targetProjectKey) ?? null)
    : null;
  const targetEnvironmentId = selectedProject?.environmentId ?? draft.targetEnvironmentId;

  const availability = resolveTargetTemplateAvailability({
    templateId: props.initialTemplate.id,
    targetEnvironmentId,
    installedByEnvironment: installedCatalog.byEnvironment,
    readyEnvironmentIds: installedCatalog.readyEnvironmentIds,
    deviceLabels: props.deviceLabels,
    operableEnvironmentIds: props.operableEnvironmentIds,
  });

  const activeTemplate =
    availability.status === "ready" ? availability.template : props.initialTemplate;
  const localized = resolveLocalizedTemplate(activeTemplate, locale);

  // Reconcile values if the target computer's installed template updated while the sheet is open.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reconciles form values when host pushes an updated template digest via OpenArtifactChanged
  useEffect(() => {
    if (availability.status !== "ready") return;
    if (availability.template.digest === lastSeenDigestRef.current) return;
    lastSeenDigestRef.current = availability.template.digest;
    setDraft((current) => ({
      ...current,
      values: reconcileTemplateFormValues(availability.template, current.values),
      submissionId: current.submittedEnvironmentId !== null ? uuidv4() : current.submissionId,
      submittedEnvironmentId: null,
    }));
    setDigestNotice(
      gt`Template updated to v${{ version: availability.template.version }} on ${{ host: availability.hostLabel }}. Review the options before confirming.`,
    );
    setSubView((current) => (current.kind === "review" ? { kind: "form" } : current));
  }, [availability, gt]);

  const rawServerConfig = useAtomValue(
    targetEnvironmentId
      ? serverEnvironment.configValueAtom(targetEnvironmentId)
      : NULL_SERVER_CONFIG_ATOM,
  );
  const targetServerConfig = serverConfigForCwd(
    rawServerConfig,
    selectedProject?.workspaceRoot ?? null,
  );
  const modelOptions = buildModelOptions(
    targetServerConfig,
    draft.modelSelection,
    undefined,
    selectedProject?.projectId ?? null,
  );
  const providerGroups = groupByProvider(modelOptions);

  const resolvedProjectDefault =
    selectedProject && targetServerConfig
      ? resolveProjectSettings(targetServerConfig.settings, selectedProject.projectId).settings
          .defaultModelSelection
      : null;
  const projectDefaultSelection =
    resolvedProjectDefault &&
    !isModelSelectionUnavailable(
      targetServerConfig,
      resolvedProjectDefault,
      selectedProject?.projectId ?? null,
    )
      ? resolvedProjectDefault
      : null;

  const effectiveModelSelection = resolveNewTaskModelSelection({
    draftSelection:
      draft.modelSelection &&
      !isModelSelectionUnavailable(
        targetServerConfig,
        draft.modelSelection,
        selectedProject?.projectId ?? null,
      )
        ? draft.modelSelection
        : null,
    projectDefaultSelection,
    stickySelection: null,
    modelOptions,
  });
  const selectedModelOption: ModelOption | null = effectiveModelSelection
    ? (modelOptions.find(
        (option) =>
          option.selection.instanceId === effectiveModelSelection.instanceId &&
          option.selection.model === effectiveModelSelection.model,
      ) ?? null)
    : null;
  const modelUnavailable =
    effectiveModelSelection === null ||
    isModelSelectionUnavailable(
      targetServerConfig,
      effectiveModelSelection,
      selectedProject?.projectId ?? null,
    );

  const distinctEnvironmentCount = new Set(props.projects.map((p) => p.environmentId)).size;
  const multiHost = distinctEnvironmentCount > 1;
  const targetHostLabel = targetEnvironmentId
    ? (props.deviceLabels.get(targetEnvironmentId) ?? String(targetEnvironmentId))
    : gt`No computer`;

  const destinationButtonLabel = selectedProject
    ? formatTemplateDestinationLabel({
        projectTitle: selectedProject.title,
        hostLabel: targetHostLabel,
        multiHost,
      })
    : gt`Select project`;
  const modelButtonLabel =
    selectedModelOption?.shortName ??
    selectedModelOption?.label ??
    effectiveModelSelection?.model ??
    gt`Select model`;

  const updateInputValue = (fieldId: string, value: string | boolean) => {
    setValidationMessage(null);
    setSubmitError(null);
    setEndedWithoutArtifact(null);
    setDraft((current) => ({
      ...current,
      values: {
        ...current.values,
        inputs: { ...current.values.inputs, [fieldId]: value },
      },
      ...(current.submittedEnvironmentId !== null
        ? { submissionId: uuidv4(), submittedEnvironmentId: null }
        : {}),
    }));
  };

  const updateModeId = (modeId: string) => {
    setValidationMessage(null);
    setSubmitError(null);
    setEndedWithoutArtifact(null);
    setDraft((current) => ({
      ...current,
      values: { ...current.values, modeId },
      ...(current.submittedEnvironmentId !== null
        ? { submissionId: uuidv4(), submittedEnvironmentId: null }
        : {}),
    }));
  };

  const updateUserNotes = (userNotes: string) => {
    setSubmitError(null);
    setEndedWithoutArtifact(null);
    setDraft((current) => ({
      ...current,
      values: { ...current.values, userNotes },
      ...(current.submittedEnvironmentId !== null
        ? { submissionId: uuidv4(), submittedEnvironmentId: null }
        : {}),
    }));
  };

  const handleSelectTargetProject = (nextProject: SpaceProjectOption) => {
    setValidationMessage(null);
    setSubmitError(null);
    setDigestNotice(null);
    setEndedWithoutArtifact(null);
    setInProgressSubmission(null);
    const nextInstalled =
      installedCatalog.byEnvironment
        .get(nextProject.environmentId)
        ?.find((item) => item.id === props.initialTemplate.id) ?? null;
    if (nextInstalled) {
      lastSeenDigestRef.current = nextInstalled.digest;
    }
    setDraft((current) =>
      switchTemplateTargetProject({
        state: current,
        nextProject,
        nextInstalledTemplate: nextInstalled,
        createSubmissionId: uuidv4,
      }),
    );
    setSubView({ kind: "form" });
  };

  const handleSwitchToInstalledHost = (envId: EnvironmentId) => {
    const projectOnHost = props.projects.find((project) => project.environmentId === envId);
    if (projectOnHost) {
      handleSelectTargetProject(projectOnHost);
      return;
    }
    const nextInstalled =
      installedCatalog.byEnvironment
        .get(envId)
        ?.find((item) => item.id === props.initialTemplate.id) ?? null;
    if (nextInstalled) {
      lastSeenDigestRef.current = nextInstalled.digest;
    }
    setDraft((current) => ({
      ...current,
      targetEnvironmentId: envId,
      targetProjectKey: null,
      modelSelection: null,
      values: nextInstalled
        ? reconcileTemplateFormValues(nextInstalled, current.values)
        : current.values,
    }));
  };

  const handleSelectModel = (selection: ModelSelection) => {
    setValidationMessage(null);
    setSubmitError(null);
    setDraft((current) => ({
      ...current,
      modelSelection: selection,
      ...(current.submittedEnvironmentId !== null
        ? { submissionId: uuidv4(), submittedEnvironmentId: null }
        : {}),
    }));
    setSubView({ kind: "form" });
  };

  const handlePickFiles = async (fieldId: string, source: "files" | "photos") => {
    if (pickingFilesForKey !== null || submitting) return;
    Keyboard.dismiss();
    setPickingFilesForKey(fieldId);
    setPickerError(null);
    setValidationMessage(null);
    const picked = await pickLocalAttachmentsForTemplate({
      source,
      existingCount: draft.localAttachments.length,
      maxBytes: targetServerConfig?.environment.capabilities?.fileAttachments?.maxUploadBytes,
    }).finally(() => {
      setPickingFilesForKey(null);
    });
    if (picked.error) {
      setPickerError(picked.error);
    }
    if (picked.attachments.length > 0) {
      for (const attachment of picked.attachments) {
        if (attachment.fileUri) {
          stagedFileUris.add(attachment.fileUri);
        }
      }
      const added: TemplateLocalAttachment[] = picked.attachments.map((attachment) => ({
        id: uuidv4(),
        inputKey: fieldId,
        attachment,
      }));
      setDraft((current) => ({
        ...current,
        localAttachments: [...current.localAttachments, ...added],
        ...(current.submittedEnvironmentId !== null
          ? { submissionId: uuidv4(), submittedEnvironmentId: null }
          : {}),
      }));
    }
  };

  const handleRemoveAttachment = (localId: string) => {
    const target = draft.localAttachments.find((item) => item.id === localId);
    setDraft((current) => ({
      ...current,
      localAttachments: current.localAttachments.filter((item) => item.id !== localId),
      ...(current.submittedEnvironmentId !== null
        ? { submissionId: uuidv4(), submittedEnvironmentId: null }
        : {}),
    }));
    if (target?.attachment.fileUri) {
      stagedFileUris.delete(target.attachment.fileUri);
      void removePersistedComposerAttachmentFile(target.attachment.fileUri);
    }
  };

  const openCreatedThread = (environmentId: EnvironmentId, threadId: ThreadId) => {
    cleanupStagedFiles();
    props.onClose();
    props.onOpenThread({ environmentId, threadId });
  };

  const handleCheckRecoveryStatus = async (recovery: PendingRecoveryState) => {
    if (checkingStatus || inFlightRef.current) return;
    setCheckingStatus(true);
    setSubmitError(null);
    const outcome = await runTemplateSubmissionStatusQuery({
      environmentId: recovery.environmentId,
      submissionId: recovery.submissionId,
    }).finally(() => {
      setCheckingStatus(false);
    });
    if (!outcome.ok) {
      setSubmitError(
        errorDisplayMessage(outcome.error, messages) ??
          gt`Still unable to reach the host. Try checking status again once reconnected.`,
      );
      return;
    }
    const queriedEnvId = selectedProject?.environmentId ?? recovery.environmentId;
    const decision = decideSubmissionRecovery({
      submittedEnvironmentId: recovery.environmentId,
      queriedEnvironmentId: queriedEnvId,
      status: outcome.status,
    });
    switch (decision.kind) {
      case "open_thread":
        setPendingRecovery(null);
        setInProgressSubmission(null);
        openCreatedThread(recovery.environmentId, decision.threadId);
        return;
      case "in_progress":
        setPendingRecovery(null);
        setInProgressSubmission({
          environmentId: recovery.environmentId,
          submissionId: recovery.submissionId,
          threadId: decision.threadId,
          phase: decision.phase,
        });
        return;
      case "ended_without_artifact":
        setPendingRecovery(null);
        setInProgressSubmission(null);
        setEndedWithoutArtifact({
          environmentId: recovery.environmentId,
          threadId: decision.threadId,
          reason: decision.reason,
        });
        setDraft((current) => ({
          ...current,
          submissionId: uuidv4(),
          submittedEnvironmentId: null,
        }));
        return;
      case "safe_to_retry":
        setPendingRecovery(null);
        setInProgressSubmission(null);
        setDraft((current) => ({ ...current, submittedEnvironmentId: null }));
        setSubmitError(
          gt`The previous request did not reach the host. Tap Confirm & create to try again.`,
        );
        return;
      case "wrong_host":
        setSubmitError(
          gt`Your previous submission was sent to another computer. Switch back to check its status, or start a new request here.`,
        );
        return;
    }
  };

  const checkRecoveryOnReconnect = useEffectEvent((recovery: PendingRecoveryState) => {
    void handleCheckRecoveryStatus(recovery);
  });

  const recoveryEnvConnectionPhase = pendingRecovery
    ? environments.find((env) => env.environmentId === pendingRecovery.environmentId)?.connection
        .phase
    : undefined;
  const prevRecoveryConnRef = useRef<string | undefined>(undefined);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- automatically checks idempotent submission status once the host reconnects after a drop
  useEffect(() => {
    const prev = prevRecoveryConnRef.current;
    prevRecoveryConnRef.current = recoveryEnvConnectionPhase;
    if (
      pendingRecovery &&
      recoveryEnvConnectionPhase === "connected" &&
      prev !== undefined &&
      prev !== "connected"
    ) {
      checkRecoveryOnReconnect(pendingRecovery);
    }
  }, [pendingRecovery, recoveryEnvConnectionPhase]);

  const navigateSubView = (next: SheetSubView) => {
    Keyboard.dismiss();
    setSubView(next);
  };

  const handleGoToReview = () => {
    Keyboard.dismiss();
    const errors = validateTemplateForm({
      targetProject: selectedProject,
      availability,
      localized,
      modelSelection: effectiveModelSelection,
      modelUnavailable,
      values: draft.values,
      localAttachments: draft.localAttachments,
    });
    if (errors.length > 0) {
      const first = errors[0]!;
      switch (first.code) {
        case "missing_project":
          setValidationMessage(gt`Choose a target project before continuing.`);
          break;
        case "template_loading":
          setValidationMessage(gt`Checking installed templates on this computer…`);
          break;
        case "template_not_installed":
          setValidationMessage(
            gt`"${{ name: localized.name }}" is not installed on ${{ host: first.hostLabel }}.`,
          );
          break;
        case "missing_model":
          setValidationMessage(gt`Choose an available model on this computer.`);
          break;
        case "missing_mode":
          setValidationMessage(gt`Choose a creation mode to continue.`);
          break;
        case "missing_required_field":
          setValidationMessage(gt`"${{ field: first.fieldLabel }}" is required.`);
          break;
      }
      return;
    }
    setValidationMessage(null);
    setSubmitError(null);
    navigateSubView({ kind: "review" });
  };

  const handleConfirmSubmit = async () => {
    Keyboard.dismiss();
    if (inFlightRef.current || submitting) return;
    if (
      !selectedProject ||
      availability.status !== "ready" ||
      !effectiveModelSelection ||
      modelUnavailable
    ) {
      return;
    }

    const recipient = {
      environmentId: selectedProject.environmentId,
      projectId: selectedProject.projectId,
      modelSelection: effectiveModelSelection,
    };
    if (!(await aiSharing.request(recipient)) || inFlightRef.current) return;
    const privacyDenial = sharingGuard(recipient, messages);
    inFlightRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setEndedWithoutArtifact(null);
    setInProgressSubmission(null);

    const targetEnvId = selectedProject.environmentId;
    const activeSubmissionId = draft.submissionId;

    // Phase 1: Upload local attachments ONLY NOW to the confirmed target computer.
    const uploadOutcome = await uploadTemplateAttachmentsForTarget({
      privacyDenial,
      targetEnvId,
      localAttachments: draft.localAttachments,
      resolveMessage: messages,
    });
    if (!uploadOutcome.ok) {
      inFlightRef.current = false;
      setSubmitting(false);
      setSubmitError(uploadOutcome.errorMessage);
      return;
    }

    if (uploadOutcome.updatedLocalAttachments.length > 0) {
      setDraft((current) => ({
        ...current,
        localAttachments: uploadOutcome.updatedLocalAttachments,
      }));
    }

    const denied = privacyDenial();
    if (denied) {
      inFlightRef.current = false;
      setSubmitting(false);
      setSubmitError(denied);
      return;
    }

    // Phase 2: Submit idempotent template creation request.
    const payload = buildTemplateSubmitInput({
      submissionId: activeSubmissionId,
      projectId: selectedProject.projectId,
      modelSelection: effectiveModelSelection,
      template: availability.template,
      values: draft.values,
      uploadedAttachments: uploadOutcome.uploadedRefs,
    });

    setDraft((current) => ({ ...current, submittedEnvironmentId: targetEnvId }));
    const outcome = await runTemplateSubmissionRequest({
      environmentId: targetEnvId,
      payload,
    }).finally(() => {
      inFlightRef.current = false;
      setSubmitting(false);
    });

    if (outcome.ok) {
      const result = outcome.result;
      if (result.phase === "artifact_created") {
        setPendingRecovery(null);
        setInProgressSubmission(null);
        openCreatedThread(targetEnvId, result.threadId);
        return;
      }
      if (result.phase === "launching" || result.phase === "message_accepted") {
        // Retain draft, local files, and original submissionId until artifact_created so recovery stays intact
        // if the run ends without publishing an artifact.
        setPendingRecovery(null);
        setInProgressSubmission({
          environmentId: targetEnvId,
          submissionId: activeSubmissionId,
          threadId: result.threadId,
          phase: result.phase,
        });
        return;
      }

      // ended_without_artifact: preserve all inputs and attachments so the user can retry or inspect.
      setInProgressSubmission(null);
      setEndedWithoutArtifact({
        environmentId: targetEnvId,
        threadId: result.threadId,
        reason: result.reason,
      });
      setDraft((current) => ({
        ...current,
        submissionId: uuidv4(),
        submittedEnvironmentId: null,
      }));
      return;
    }

    const classified = classifyTemplateSubmitError(
      outcome.error,
      gt`Could not start creation from this template. Try again.`,
    );
    if (classified.kind === "template_digest_changed") {
      refreshInstalledTemplates(targetEnvId);
      setDraft((current) => ({
        ...current,
        submissionId: uuidv4(),
        submittedEnvironmentId: null,
      }));
      setDigestNotice(
        classified.currentVersion
          ? gt`Template updated to v${{ version: classified.currentVersion }} on ${{ host: targetHostLabel }}. Review the latest options and confirm again.`
          : classified.message,
      );
      setSubView({ kind: "form" });
    } else if (classified.kind === "template_not_installed") {
      refreshInstalledTemplates(targetEnvId);
      setDraft((current) => ({
        ...current,
        submissionId: uuidv4(),
        submittedEnvironmentId: null,
      }));
      setSubView({ kind: "form" });
    } else if (classified.kind === "conflict") {
      setDraft((current) => ({
        ...current,
        submissionId: uuidv4(),
        submittedEnvironmentId: null,
      }));
      setSubmitError(gt`This request ID was already used. Tap Confirm & create to send again.`);
    } else if (classified.kind === "invalid_request") {
      setDraft((current) => ({
        ...current,
        submissionId: uuidv4(),
        submittedEnvironmentId: null,
      }));
      setSubmitError(classified.message);
    } else {
      // RPC was dispatched to targetEnvId and transport failed: keep submissionId for recovery.
      setPendingRecovery({
        environmentId: targetEnvId,
        submissionId: activeSubmissionId,
        message: classified.message,
      });
    }
  };

  const sheetTitle = (() => {
    switch (subView.kind) {
      case "form":
        return localized.name;
      case "review":
        return gt`Review & create`;
      case "target-picker":
        return gt`Computer & project`;
      case "model-picker":
        return gt`Model`;
      case "mode-picker":
        return gt`Creation mode`;
      case "select-picker": {
        const field = localized.inputs.find((item) => item.id === subView.fieldId);
        return field?.localizedLabel ?? gt`Select option`;
      }
    }
  })();

  const handleBack = subView.kind === "form" ? undefined : () => navigateSubView({ kind: "form" });

  const renderAttachmentZone = (field: LocalizedTemplateInputField) => {
    const attached = draft.localAttachments.filter((item) => item.inputKey === field.id);
    const picking = pickingFilesForKey === field.id;
    return (
      <View className="gap-2">
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-1.5">
            <SymbolView
              name="paperclip"
              size={13}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
            <AppText className="text-xs font-t3-medium text-foreground-muted">
              {gt`Local files`}
            </AppText>
          </View>
          <AppText className="text-[11px] text-foreground-muted">
            {gt`Not uploaded until you confirm`}
          </AppText>
        </View>

        {attached.length > 0 ? (
          <View className="overflow-hidden rounded-xl border border-border bg-card">
            {attached.map((item, index) => (
              <View
                key={item.id}
                className={
                  index > 0
                    ? "min-h-[48px] flex-row items-center gap-2.5 border-t border-border px-3 py-2"
                    : "min-h-[48px] flex-row items-center gap-2.5 px-3 py-2"
                }
              >
                <SymbolView
                  name={item.attachment.type === "image" ? "photo" : "doc.text"}
                  size={16}
                  tintColorClassName="accent-foreground-muted"
                  type="monochrome"
                />
                <View className="min-w-0 flex-1">
                  <AppText numberOfLines={1} className="text-sm font-t3-medium text-foreground">
                    {item.attachment.name}
                  </AppText>
                  <AppText className="text-xs text-foreground-muted">
                    {formatAttachmentSize(item.attachment.sizeBytes, messages, formattingLocale)}
                  </AppText>
                </View>
                <Pressable
                  testID={`template-remove-file-${item.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={gt`Remove ${{ name: item.attachment.name }}`}
                  disabled={submitting}
                  onPress={() => handleRemoveAttachment(item.id)}
                  className="size-11 items-center justify-center rounded-lg active:opacity-70"
                >
                  <SymbolView
                    name="xmark"
                    size={15}
                    tintColorClassName="accent-foreground-muted"
                    type="monochrome"
                  />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        <View className="flex-row gap-2">
          <Pressable
            testID={`template-pick-files-${field.id}`}
            accessibilityRole="button"
            disabled={picking || submitting}
            onPress={() => void handlePickFiles(field.id, "files")}
            className="min-h-[44px] flex-1 flex-row items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 active:opacity-75 disabled:opacity-50"
          >
            {picking ? (
              <AppActivityIndicator size="small" />
            ) : (
              <SymbolView
                name="folder"
                size={16}
                tintColorClassName="accent-foreground-muted"
                type="monochrome"
              />
            )}
            <AppText className="text-sm font-t3-medium text-foreground">{gt`Choose files`}</AppText>
          </Pressable>
          <Pressable
            testID={`template-pick-photos-${field.id}`}
            accessibilityRole="button"
            disabled={picking || submitting}
            onPress={() => void handlePickFiles(field.id, "photos")}
            className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl border border-border bg-card px-3.5 active:opacity-75 disabled:opacity-50"
          >
            <SymbolView
              name="photo"
              size={16}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
            <AppText className="text-sm font-t3-medium text-foreground">{gt`Photos`}</AppText>
          </Pressable>
        </View>
      </View>
    );
  };

  const renderPrimaryField = (field: LocalizedTemplateInputField) => {
    const rawValue = draft.values.inputs[field.id];
    const textValue = typeof rawValue === "string" ? rawValue : "";

    return (
      <View key={field.id} className="gap-2">
        <View className="flex-row items-center gap-1">
          <AppText className="text-xs font-t3-medium text-foreground-muted">
            {field.localizedLabel}
          </AppText>
          {field.required ? (
            <AppText className="text-xs font-t3-medium text-danger-foreground">*</AppText>
          ) : null}
        </View>

        {field.type === "source" ? (
          <View className="gap-2.5">
            <TextInput
              testID={`template-input-${field.id}`}
              value={textValue}
              onChangeText={(next) => updateInputValue(field.id, next)}
              placeholder={field.localizedPlaceholder ?? gt`Paste text or link…`}
              placeholderTextColor={colors["--color-foreground-muted"]}
              multiline
              textAlignVertical="top"
              editable={!submitting}
              style={{
                minHeight: 88,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors["--color-input-border"] ?? colors["--color-border"],
                backgroundColor: colors["--color-card"],
                color: colors["--color-foreground"],
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontSize: 16,
              }}
            />
            {renderAttachmentZone(field)}
          </View>
        ) : field.type === "files" ? (
          renderAttachmentZone(field)
        ) : field.type === "longtext" ? (
          <TextInput
            testID={`template-input-${field.id}`}
            value={textValue}
            onChangeText={(next) => updateInputValue(field.id, next)}
            placeholder={field.localizedPlaceholder ?? ""}
            placeholderTextColor={colors["--color-foreground-muted"]}
            multiline
            textAlignVertical="top"
            editable={!submitting}
            style={{
              minHeight: 96,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors["--color-input-border"] ?? colors["--color-border"],
              backgroundColor: colors["--color-card"],
              color: colors["--color-foreground"],
              paddingHorizontal: 12,
              paddingVertical: 10,
              fontSize: 16,
            }}
          />
        ) : field.type === "boolean" ? (
          <View className="min-h-[48px] flex-row items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2">
            <AppText className="min-w-0 flex-1 text-sm font-t3-medium text-foreground">
              {field.localizedLabel}
            </AppText>
            <ThemedSwitch
              accessibilityLabel={field.localizedLabel}
              value={rawValue === true}
              disabled={submitting || field.isLocked}
              onValueChange={(next) => updateInputValue(field.id, next)}
            />
          </View>
        ) : field.type === "select" ? (
          <Pressable
            testID={`template-select-${field.id}`}
            accessibilityRole="button"
            disabled={submitting || field.isLocked}
            onPress={() => navigateSubView({ kind: "select-picker", fieldId: field.id })}
            className="min-h-[48px] flex-row items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2 active:opacity-75 disabled:opacity-65"
          >
            <AppText numberOfLines={1} className="min-w-0 flex-1 text-base text-foreground">
              {field.isLocked
                ? (field.lockedDisplayValue ?? String(field.lockedValue))
                : textValue.length > 0
                  ? (field.optionLabels[textValue] ?? textValue)
                  : gt`Choose an option`}
            </AppText>
            <SymbolView
              name={field.isLocked ? "lock" : "chevron.right"}
              size={14}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          </Pressable>
        ) : (
          <TextInput
            testID={`template-input-${field.id}`}
            value={textValue}
            onChangeText={(next) => updateInputValue(field.id, next)}
            placeholder={field.localizedPlaceholder ?? ""}
            placeholderTextColor={colors["--color-foreground-muted"]}
            keyboardType={field.type === "url" ? "url" : "default"}
            autoCapitalize={field.type === "url" ? "none" : "sentences"}
            autoCorrect={field.type !== "url"}
            editable={!submitting}
            style={{
              minHeight: 44,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors["--color-input-border"] ?? colors["--color-border"],
              backgroundColor: colors["--color-card"],
              color: colors["--color-foreground"],
              paddingHorizontal: 12,
              fontSize: 16,
            }}
          />
        )}

        {field.localizedHelp ? (
          <AppText className="text-xs leading-5 text-foreground-muted">
            {field.localizedHelp}
          </AppText>
        ) : null}
      </View>
    );
  };

  const renderOptionRow = (field: LocalizedTemplateInputField, index: number) => {
    const rawValue = draft.values.inputs[field.id];
    const textValue = typeof rawValue === "string" ? rawValue : "";
    const borderClass = index > 0 ? "border-t border-border" : "";

    if (field.isLocked) {
      return (
        <View
          key={field.id}
          testID={`template-option-locked-${field.id}`}
          className={`${borderClass} gap-1.5 px-3.5 py-3`}
        >
          <View className="min-h-[28px] flex-row items-center justify-between gap-2">
            <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
              <AppText className="text-sm font-t3-medium text-foreground">
                {field.localizedLabel}
              </AppText>
              <View className="rounded bg-warning px-1.5 py-0.5">
                <AppText className="text-[11px] font-t3-medium text-warning-foreground">
                  {gt`Auto fallback`}
                </AppText>
              </View>
            </View>
            <View className="flex-row items-center gap-1.5">
              <AppText className="text-sm text-foreground-muted">
                {field.lockedDisplayValue ?? String(field.lockedValue)}
              </AppText>
              <SymbolView
                name="lock"
                size={13}
                tintColorClassName="accent-foreground-muted"
                type="monochrome"
              />
            </View>
          </View>
          {field.localizedHelp ? (
            <AppText className="text-xs leading-4 text-foreground-muted">
              {field.localizedHelp}
            </AppText>
          ) : null}
        </View>
      );
    }

    if (field.type === "boolean") {
      return (
        <View
          key={field.id}
          className={`${borderClass} min-h-[52px] flex-row items-center justify-between gap-3 px-3.5 py-2.5`}
        >
          <View className="min-w-0 flex-1 gap-0.5">
            <AppText className="text-sm font-t3-medium text-foreground">
              {field.localizedLabel}
            </AppText>
            {field.localizedHelp ? (
              <AppText className="text-xs leading-4 text-foreground-muted">
                {field.localizedHelp}
              </AppText>
            ) : null}
          </View>
          <ThemedSwitch
            accessibilityLabel={field.localizedLabel}
            value={rawValue === true}
            disabled={submitting}
            onValueChange={(next) => updateInputValue(field.id, next)}
          />
        </View>
      );
    }

    if (field.type === "select") {
      const displayValue =
        textValue.length > 0 ? (field.optionLabels[textValue] ?? textValue) : gt`Auto`;
      return (
        <Pressable
          key={field.id}
          testID={`template-option-select-${field.id}`}
          accessibilityRole="button"
          disabled={submitting}
          onPress={() => navigateSubView({ kind: "select-picker", fieldId: field.id })}
          className={`${borderClass} min-h-[52px] flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:opacity-75`}
        >
          <View className="min-w-0 flex-1 gap-0.5">
            <AppText className="text-sm font-t3-medium text-foreground">
              {field.localizedLabel}
            </AppText>
            {field.localizedHelp ? (
              <AppText numberOfLines={2} className="text-xs leading-4 text-foreground-muted">
                {field.localizedHelp}
              </AppText>
            ) : null}
          </View>
          <View className="flex-row items-center gap-1.5">
            <AppText numberOfLines={1} className="max-w-[140px] text-sm text-foreground-muted">
              {displayValue}
            </AppText>
            <SymbolView
              name="chevron.right"
              size={13}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          </View>
        </Pressable>
      );
    }

    // Optional text / url inside Settings block.
    return (
      <View key={field.id} className={`${borderClass} gap-1.5 px-3.5 py-2.5`}>
        <AppText className="text-sm font-t3-medium text-foreground">{field.localizedLabel}</AppText>
        <TextInput
          testID={`template-option-input-${field.id}`}
          value={textValue}
          onChangeText={(next) => updateInputValue(field.id, next)}
          placeholder={field.localizedPlaceholder ?? gt`Optional`}
          placeholderTextColor={colors["--color-foreground-muted"]}
          keyboardType={field.type === "url" ? "url" : "default"}
          autoCapitalize={field.type === "url" ? "none" : "sentences"}
          autoCorrect={field.type !== "url"}
          editable={!submitting}
          style={{
            minHeight: 40,
            color: colors["--color-foreground"],
            fontSize: 16,
            paddingVertical: 4,
          }}
        />
        {field.localizedHelp ? (
          <AppText className="text-xs leading-4 text-foreground-muted">
            {field.localizedHelp}
          </AppText>
        ) : null}
      </View>
    );
  };

  const renderStatusBanners = () => (
    <>
      {availability.status === "not_installed" ? (
        <View
          testID="template-not-installed-banner"
          className="gap-2.5 rounded-2xl border border-warning-border bg-warning p-3.5"
        >
          <View className="flex-row items-center gap-2">
            <SymbolView
              name="exclamationmark.triangle"
              size={16}
              tintColorClassName="accent-warning-foreground"
              type="monochrome"
            />
            <AppText className="min-w-0 flex-1 text-sm font-t3-semibold text-warning-foreground">
              {gt`"${{ name: localized.name }}" is not installed on ${{ host: availability.hostLabel }}`}
            </AppText>
          </View>
          <AppText className="text-xs leading-5 text-foreground">
            {gt`Install it in Space → Templates on Desktop or Web connected to ${{ host: availability.hostLabel }}. Your inputs and local files stay on this phone, and Bottega will not switch computers automatically.`}
          </AppText>
          {availability.installedHosts.length > 0 ? (
            <View className="flex-row flex-wrap gap-2 pt-0.5">
              {availability.installedHosts.map((host) => (
                <Pressable
                  key={host.environmentId}
                  testID={`template-switch-host-${host.environmentId}`}
                  accessibilityRole="button"
                  onPress={() => handleSwitchToInstalledHost(host.environmentId)}
                  className="min-h-[44px] flex-row items-center gap-1.5 rounded-xl border border-border bg-card px-3 active:opacity-75"
                >
                  <SymbolView
                    name="desktopcomputer"
                    size={14}
                    tintColorClassName="accent-foreground"
                    type="monochrome"
                  />
                  <AppText className="text-xs font-t3-medium text-foreground">
                    {gt`Switch to ${{ host: host.hostLabel }}`}
                  </AppText>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {digestNotice ? (
        <View
          testID="template-digest-changed-banner"
          className="gap-1.5 rounded-2xl border border-warning-border bg-warning p-3.5"
        >
          <View className="flex-row items-center gap-2">
            <SymbolView
              name="arrow.clockwise"
              size={15}
              tintColorClassName="accent-warning-foreground"
              type="monochrome"
            />
            <AppText className="min-w-0 flex-1 text-sm font-t3-semibold text-warning-foreground">
              {gt`Template updated`}
            </AppText>
          </View>
          <AppText className="text-xs leading-5 text-foreground">{digestNotice}</AppText>
        </View>
      ) : null}

      {pendingRecovery ? (
        <View
          testID="template-recovery-banner"
          className="gap-2.5 rounded-2xl border border-warning-border bg-warning p-3.5"
        >
          <View className="flex-row items-center gap-2">
            <SymbolView
              name="exclamationmark.triangle"
              size={16}
              tintColorClassName="accent-warning-foreground"
              type="monochrome"
            />
            <AppText className="min-w-0 flex-1 text-sm font-t3-semibold text-warning-foreground">
              {gt`Connection interrupted`}
            </AppText>
          </View>
          <AppText className="text-xs leading-5 text-foreground">
            {gt`Check status after reconnecting so Bottega recovers the existing conversation instead of creating a duplicate.`}
          </AppText>
          <Button
            label={gt`Check status`}
            tone="secondary"
            size="compact"
            loading={checkingStatus}
            disabled={checkingStatus || submitting}
            onPress={() => void handleCheckRecoveryStatus(pendingRecovery)}
          />
        </View>
      ) : null}

      {inProgressSubmission ? (
        <View
          testID="template-in-progress-banner"
          className="gap-2.5 rounded-2xl border border-border bg-card p-3.5"
        >
          <View className="flex-row items-center gap-2">
            <AppActivityIndicator size="small" />
            <AppText className="min-w-0 flex-1 text-sm font-t3-semibold text-foreground">
              {inProgressSubmission.phase === "launching"
                ? gt`Starting conversation and sending template inputs…`
                : gt`Message accepted. Waiting for artifact creation…`}
            </AppText>
          </View>
          <AppText className="text-xs leading-5 text-foreground-muted">
            {gt`Your inputs and local files stay here until the artifact is created so you can recover cleanly if the run stops early.`}
          </AppText>
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={gt`Check status`}
              tone="secondary"
              size="compact"
              loading={checkingStatus}
              disabled={checkingStatus || submitting}
              onPress={() =>
                void handleCheckRecoveryStatus({
                  environmentId: inProgressSubmission.environmentId,
                  submissionId: inProgressSubmission.submissionId,
                  message: "",
                })
              }
            />
          </View>
        </View>
      ) : null}

      {endedWithoutArtifact ? (
        <View
          testID="template-ended-without-artifact-banner"
          className="gap-2.5 rounded-2xl border border-warning-border bg-warning p-3.5"
        >
          <View className="flex-row items-center gap-2">
            <SymbolView
              name="exclamationmark.circle"
              size={16}
              tintColorClassName="accent-warning-foreground"
              type="monochrome"
            />
            <AppText className="min-w-0 flex-1 text-sm font-t3-semibold text-warning-foreground">
              {gt`No artifact was created`}
            </AppText>
          </View>
          <AppText className="text-xs leading-5 text-foreground">
            {endedWithoutArtifact.reason}
          </AppText>
          <AppText className="text-xs leading-4 text-foreground-muted">
            {gt`Your form inputs and files are still here so you can retry or inspect the conversation.`}
          </AppText>
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={gt`Open conversation`}
              tone="secondary"
              size="compact"
              onPress={() =>
                openCreatedThread(endedWithoutArtifact.environmentId, endedWithoutArtifact.threadId)
              }
            />
            <Button
              label={gt`Edit inputs`}
              tone="text"
              size="compact"
              onPress={() => {
                setEndedWithoutArtifact(null);
                setSubView({ kind: "form" });
              }}
            />
          </View>
        </View>
      ) : null}

      {pickerError ? (
        <AppText accessibilityRole="alert" className="text-xs text-danger-foreground">
          {pickerError}
        </AppText>
      ) : null}
      {validationMessage ? (
        <AppText accessibilityRole="alert" className="text-xs text-danger-foreground">
          {validationMessage}
        </AppText>
      ) : null}
      {submitError ? (
        <AppText accessibilityRole="alert" className="text-xs text-danger-foreground">
          {submitError}
        </AppText>
      ) : null}
    </>
  );

  const renderFormView = () => {
    const canProceed =
      availability.status === "ready" && selectedProject !== null && !modelUnavailable;

    const toolbar = (
      <View className="flex-1 flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row items-center gap-0.5">
          <Pressable
            testID="template-destination-button"
            accessibilityRole="button"
            accessibilityLabel={gt`Destination: ${{ destination: destinationButtonLabel }}`}
            disabled={submitting}
            onPress={() => navigateSubView({ kind: "target-picker" })}
            className="min-h-[44px] max-w-[56%] flex-row items-center gap-1 rounded-lg px-2 active:bg-subtle"
          >
            <SymbolView
              name="desktopcomputer"
              size={14}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
            <AppText numberOfLines={1} className="shrink text-xs font-t3-medium text-foreground">
              {destinationButtonLabel}
            </AppText>
            <SymbolView
              name="chevron.down"
              size={10}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          </Pressable>

          <Pressable
            testID="template-model-button"
            accessibilityRole="button"
            accessibilityLabel={gt`Model: ${{ model: modelButtonLabel }}`}
            disabled={submitting || !selectedProject}
            onPress={() => navigateSubView({ kind: "model-picker" })}
            className="min-h-[44px] max-w-[44%] flex-row items-center gap-1 rounded-lg px-2 active:bg-subtle disabled:opacity-50"
          >
            <SymbolView
              name="brain"
              size={14}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
            <AppText numberOfLines={1} className="shrink text-xs font-t3-medium text-foreground">
              {modelButtonLabel}
            </AppText>
            <SymbolView
              name="chevron.down"
              size={10}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          </Pressable>
        </View>

        <View testID="template-next-review-button">
          <Button
            label={gt`Next: Review`}
            tone="primary"
            size="compact"
            disabled={!canProceed || submitting}
            onPress={handleGoToReview}
          />
        </View>
      </View>
    );

    return (
      <TemplateSheetKeyboardBody toolbar={toolbar}>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerClassName={Platform.OS === "ios" ? "gap-4 px-4 pt-2 pb-6" : "gap-4 pb-6"}
        >
          {/* Template identity header */}
          <View className="flex-row items-center gap-3">
            <SpaceTemplateIcon
              base={activeTemplate.base}
              cachedIconDataUrl={activeTemplate.cachedIconDataUrl}
              isDark={isDark}
              size={38}
            />
            <View className="min-w-0 flex-1 gap-0.5">
              <AppText numberOfLines={1} className="text-base font-t3-semibold text-foreground">
                {localized.name}
              </AppText>
              <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                {`${kindLabel(activeTemplate.base)} · v${activeTemplate.version} · ${targetHostLabel}`}
              </AppText>
            </View>
          </View>

          {renderStatusBanners()}

          {/* Creation modes */}
          {localized.modeDisplayStyle === "radio" ? (
            <View className="gap-2">
              <AppText className="text-xs font-t3-medium text-foreground-muted">
                {gt`Creation mode`}
              </AppText>
              <View className="overflow-hidden rounded-2xl border border-border bg-card">
                {localized.modes.map((mode, index) => {
                  const selected = draft.values.modeId === mode.id;
                  return (
                    <Pressable
                      key={mode.id}
                      testID={`template-mode-${mode.id}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      disabled={submitting}
                      onPress={() => updateModeId(mode.id)}
                      className={
                        index > 0
                          ? "min-h-[48px] flex-row items-center justify-between gap-3 border-t border-border px-3.5 py-2.5 active:opacity-75"
                          : "min-h-[48px] flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:opacity-75"
                      }
                    >
                      <AppText className="min-w-0 flex-1 text-sm font-t3-medium text-foreground">
                        {mode.localizedLabel}
                      </AppText>
                      {selected ? (
                        <SymbolView
                          name="checkmark"
                          size={15}
                          tintColorClassName="accent-foreground"
                          type="monochrome"
                        />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : localized.modeDisplayStyle === "select" ? (
            <View className="gap-2">
              <AppText className="text-xs font-t3-medium text-foreground-muted">
                {gt`Creation mode`}
              </AppText>
              <Pressable
                accessibilityRole="button"
                disabled={submitting}
                onPress={() => navigateSubView({ kind: "mode-picker" })}
                className="min-h-[48px] flex-row items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 active:opacity-75"
              >
                <AppText numberOfLines={1} className="min-w-0 flex-1 text-base text-foreground">
                  {localized.modes.find((mode) => mode.id === draft.values.modeId)
                    ?.localizedLabel ?? gt`Choose a mode`}
                </AppText>
                <SymbolView
                  name="chevron.right"
                  size={13}
                  tintColorClassName="accent-foreground-muted"
                  type="monochrome"
                />
              </Pressable>
            </View>
          ) : null}

          {/* Primary full-width inputs */}
          {localized.primaryInputs.map(renderPrimaryField)}

          {/* Flat Settings-style Template options block (hidden when empty) */}
          {localized.hasOptionsSection ? (
            <View testID="template-options-section" className="gap-2">
              <AppText className="text-xs font-t3-medium text-foreground-muted">
                {gt`Template options`}
              </AppText>
              <View className="overflow-hidden rounded-2xl border border-border bg-card">
                {localized.optionInputs.map(renderOptionRow)}
              </View>
            </View>
          ) : null}

          {/* Optional additional notes */}
          <View className="gap-2">
            <AppText className="text-xs font-t3-medium text-foreground-muted">
              {gt`Additional notes (optional)`}
            </AppText>
            <TextInput
              testID="template-user-notes-input"
              value={draft.values.userNotes}
              onChangeText={updateUserNotes}
              placeholder={gt`Any extra instructions or preferences…`}
              placeholderTextColor={colors["--color-foreground-muted"]}
              multiline
              textAlignVertical="top"
              editable={!submitting}
              style={{
                minHeight: 72,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors["--color-input-border"] ?? colors["--color-border"],
                backgroundColor: colors["--color-card"],
                color: colors["--color-foreground"],
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontSize: 16,
              }}
            />
          </View>
        </ScrollView>
      </TemplateSheetKeyboardBody>
    );
  };

  const renderReviewView = () => {
    const selectedMode = localized.modes.find((mode) => mode.id === draft.values.modeId);
    const optionSummary = summarizeTemplateReviewOptions({
      localized,
      values: draft.values,
      autoLabel: gt`Auto`,
      yesLabel: gt`Yes`,
      noLabel: gt`No`,
      autoFallbackTag: gt`Auto fallback`,
    });
    const canConfirm =
      availability.status === "ready" &&
      selectedProject !== null &&
      effectiveModelSelection !== null &&
      !modelUnavailable &&
      !submitting &&
      !checkingStatus &&
      inProgressSubmission === null;

    const toolbar = (
      <View className="flex-1 flex-row items-center justify-between gap-2.5">
        <Button
          label={gt`Back`}
          tone="text"
          disabled={submitting}
          onPress={() => navigateSubView({ kind: "form" })}
        />
        <View testID="template-confirm-create-button">
          <Button
            label={gt`Confirm & create`}
            tone="primary"
            loading={submitting}
            disabled={!canConfirm}
            onPress={() => void handleConfirmSubmit()}
          />
        </View>
      </View>
    );

    return (
      <TemplateSheetKeyboardBody toolbar={toolbar}>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          contentContainerClassName={Platform.OS === "ios" ? "gap-4 px-4 pt-2 pb-6" : "gap-4 pb-6"}
        >
          {renderStatusBanners()}

          <View className="overflow-hidden rounded-2xl border border-border bg-card">
            <ReviewRow label={gt`Computer`} value={targetHostLabel} />
            <ReviewRow label={gt`Project`} value={selectedProject?.title ?? gt`None`} separated />
            <ReviewRow
              label={gt`Model`}
              value={
                selectedModelOption
                  ? `${selectedModelOption.providerLabel} · ${selectedModelOption.label}`
                  : modelButtonLabel
              }
              separated
            />
            <ReviewRow
              label={gt`Template`}
              value={`${localized.name} · v${activeTemplate.version}`}
              separated
            />
            {selectedMode ? (
              <ReviewRow label={gt`Creation mode`} value={selectedMode.localizedLabel} separated />
            ) : null}
            {optionSummary.map((row) => (
              <ReviewRow key={row.fieldId} label={row.label} value={row.valueLabel} separated />
            ))}
          </View>

          {/* Primary text inputs & notes summary */}
          {localized.primaryInputs.some((field) => {
            const val = draft.values.inputs[field.id];
            return typeof val === "string" && val.trim().length > 0;
          }) || draft.values.userNotes.trim().length > 0 ? (
            <View className="gap-2">
              <AppText className="text-xs font-t3-medium text-foreground-muted">
                {gt`Inputs`}
              </AppText>
              <View className="gap-2.5 rounded-2xl border border-border bg-card p-3.5">
                {localized.primaryInputs.map((field) => {
                  const val = draft.values.inputs[field.id];
                  if (typeof val !== "string" || val.trim().length === 0) return null;
                  return (
                    <View key={field.id} className="gap-0.5">
                      <AppText className="text-xs font-t3-medium text-foreground-muted">
                        {field.localizedLabel}
                      </AppText>
                      <AppText numberOfLines={4} className="text-sm text-foreground">
                        {val.trim()}
                      </AppText>
                    </View>
                  );
                })}
                {draft.values.userNotes.trim().length > 0 ? (
                  <View className="gap-0.5">
                    <AppText className="text-xs font-t3-medium text-foreground-muted">
                      {gt`Additional notes`}
                    </AppText>
                    <AppText numberOfLines={4} className="text-sm text-foreground">
                      {draft.values.userNotes.trim()}
                    </AppText>
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* Attachments to upload on confirm */}
          <View className="gap-2">
            <AppText className="text-xs font-t3-medium text-foreground-muted">
              {gt`Files to upload`}
            </AppText>
            {draft.localAttachments.length > 0 ? (
              <View className="overflow-hidden rounded-2xl border border-border bg-card">
                {draft.localAttachments.map((item, index) => (
                  <View
                    key={item.id}
                    className={
                      index > 0
                        ? "min-h-[48px] flex-row items-center gap-2.5 border-t border-border px-3.5 py-2.5"
                        : "min-h-[48px] flex-row items-center gap-2.5 px-3.5 py-2.5"
                    }
                  >
                    <SymbolView
                      name={item.attachment.type === "image" ? "photo" : "doc.text"}
                      size={16}
                      tintColorClassName="accent-foreground-muted"
                      type="monochrome"
                    />
                    <AppText
                      numberOfLines={1}
                      className="min-w-0 flex-1 text-sm font-t3-medium text-foreground"
                    >
                      {item.attachment.name}
                    </AppText>
                    <AppText className="text-xs text-foreground-muted">
                      {formatAttachmentSize(item.attachment.sizeBytes, messages, formattingLocale)}
                    </AppText>
                  </View>
                ))}
              </View>
            ) : (
              <AppText className="text-xs text-foreground-muted">{gt`No files attached.`}</AppText>
            )}
            {draft.localAttachments.length > 0 ? (
              <AppText className="text-xs leading-5 text-foreground-muted">
                {Platform.OS === "ios"
                  ? gt`${{ computer: targetHostLabel }} may send messages, attachments, project files and command output to these services for replies, tasks, chat titles and branch names.`
                  : gt`On confirm, these files will be uploaded only to ${{ host: targetHostLabel }}, creating 1 new conversation and 1 artifact.`}
              </AppText>
            ) : (
              <AppText className="text-xs leading-5 text-foreground-muted">
                {gt`Confirming starts 1 new conversation on ${{ host: targetHostLabel }} to create 1 artifact.`}
              </AppText>
            )}
          </View>
        </ScrollView>
      </TemplateSheetKeyboardBody>
    );
  };

  const renderTargetPickerView = () => {
    const groupedProjects = new Map<EnvironmentId, SpaceProjectOption[]>();
    for (const project of props.projects) {
      const list = groupedProjects.get(project.environmentId) ?? [];
      list.push(project);
      groupedProjects.set(project.environmentId, list);
    }

    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-4 px-4 pt-2 pb-8"
      >
        <AppText className="text-xs leading-5 text-foreground-muted">
          {gt`Switching computers keeps your inputs and local files on this phone with nothing uploaded until you confirm.`}
        </AppText>
        {[...groupedProjects.entries()].map(([envId, envProjects]) => {
          const hostLabel = props.deviceLabels.get(envId) ?? String(envId);
          const hasTemplate = (installedCatalog.byEnvironment.get(envId) ?? []).some(
            (item) => item.id === props.initialTemplate.id,
          );
          const ready = installedCatalog.readyEnvironmentIds.has(envId);
          return (
            <View key={envId} className="gap-1.5">
              <View className="flex-row items-center justify-between px-0.5">
                <AppText className="text-xs font-t3-medium text-foreground-muted">
                  {hostLabel}
                </AppText>
                {ready ? (
                  <AppText
                    className={
                      hasTemplate
                        ? "text-[11px] font-t3-medium text-foreground-muted"
                        : "text-[11px] font-t3-medium text-warning-foreground"
                    }
                  >
                    {hasTemplate ? gt`Template installed` : gt`Not installed`}
                  </AppText>
                ) : null}
              </View>
              <View className="overflow-hidden rounded-2xl border border-border bg-card">
                {envProjects.map((project, index) => {
                  const selected = selectedProject?.key === project.key;
                  return (
                    <Pressable
                      key={project.key}
                      testID={`template-target-project-${project.key}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => handleSelectTargetProject(project)}
                      className={
                        index > 0
                          ? "min-h-[52px] flex-row items-center justify-between gap-3 border-t border-border px-3.5 py-2.5 active:opacity-75"
                          : "min-h-[52px] flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:opacity-75"
                      }
                    >
                      <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                        <ProjectFavicon
                          environmentId={project.environmentId}
                          projectTitle={project.title}
                          workspaceRoot={project.workspaceRoot}
                          faviconPath={project.faviconPath}
                          projectIcon={project.projectIcon}
                          size={22}
                        />
                        <AppText
                          numberOfLines={1}
                          className="min-w-0 flex-1 text-sm font-t3-medium text-foreground"
                        >
                          {project.title}
                        </AppText>
                      </View>
                      {selected ? (
                        <SymbolView
                          name="checkmark"
                          size={15}
                          tintColorClassName="accent-foreground"
                          type="monochrome"
                        />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
      </ScrollView>
    );
  };

  const renderModelPickerView = () => (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}
      contentContainerClassName="gap-4 px-4 pt-2 pb-8"
    >
      {providerGroups.length === 0 ? (
        <AppText className="text-sm text-foreground-muted">
          {gt`No available models found on ${{ host: targetHostLabel }}.`}
        </AppText>
      ) : (
        providerGroups.map((group) => (
          <View key={group.providerKey} className="gap-1.5">
            <AppText className="px-0.5 text-xs font-t3-medium text-foreground-muted">
              {group.providerLabel}
            </AppText>
            <View className="overflow-hidden rounded-2xl border border-border bg-card">
              {group.models.map((option, index) => {
                const selected =
                  effectiveModelSelection?.instanceId === option.selection.instanceId &&
                  effectiveModelSelection?.model === option.selection.model;
                return (
                  <Pressable
                    key={option.key}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    disabled={option.isUnavailable}
                    onPress={() => handleSelectModel(option.selection)}
                    className={
                      index > 0
                        ? "min-h-[52px] flex-row items-center justify-between gap-3 border-t border-border px-3.5 py-2.5 active:opacity-75 disabled:opacity-45"
                        : "min-h-[52px] flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:opacity-75 disabled:opacity-45"
                    }
                  >
                    <View className="min-w-0 flex-1 gap-0.5">
                      <AppText numberOfLines={1} className="text-sm font-t3-medium text-foreground">
                        {option.label}
                      </AppText>
                      {option.subtitle ? (
                        <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                          {option.subtitle}
                        </AppText>
                      ) : null}
                    </View>
                    {selected ? (
                      <SymbolView
                        name="checkmark"
                        size={15}
                        tintColorClassName="accent-foreground"
                        type="monochrome"
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );

  const renderModePickerView = () => (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}
      contentContainerClassName="gap-2 px-4 pt-2 pb-8"
    >
      <View className="overflow-hidden rounded-2xl border border-border bg-card">
        {localized.modes.map((mode, index) => {
          const selected = draft.values.modeId === mode.id;
          return (
            <Pressable
              key={mode.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => {
                updateModeId(mode.id);
                setSubView({ kind: "form" });
              }}
              className={
                index > 0
                  ? "min-h-[52px] flex-row items-center justify-between gap-3 border-t border-border px-3.5 py-2.5 active:opacity-75"
                  : "min-h-[52px] flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:opacity-75"
              }
            >
              <AppText className="min-w-0 flex-1 text-sm font-t3-medium text-foreground">
                {mode.localizedLabel}
              </AppText>
              {selected ? (
                <SymbolView
                  name="checkmark"
                  size={15}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );

  const renderSelectPickerView = (fieldId: string) => {
    const field = localized.inputs.find((item) => item.id === fieldId);
    if (!field) return null;
    const currentValue =
      typeof draft.values.inputs[field.id] === "string"
        ? (draft.values.inputs[field.id] as string)
        : "";
    const options = field.options ?? [];

    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-3 px-4 pt-2 pb-8"
      >
        {field.localizedHelp ? (
          <AppText className="px-0.5 text-xs leading-5 text-foreground-muted">
            {field.localizedHelp}
          </AppText>
        ) : null}
        <View className="overflow-hidden rounded-2xl border border-border bg-card">
          {!field.required ? (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: currentValue === "" }}
              onPress={() => {
                updateInputValue(field.id, "");
                setSubView({ kind: "form" });
              }}
              className="min-h-[52px] flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:opacity-75"
            >
              <AppText className="text-sm font-t3-medium text-foreground">{gt`Auto`}</AppText>
              {currentValue === "" ? (
                <SymbolView
                  name="checkmark"
                  size={15}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              ) : null}
            </Pressable>
          ) : null}
          {options.map((opt, index) => {
            const selected = currentValue === opt;
            const separated = !field.required || index > 0;
            return (
              <Pressable
                key={opt}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  updateInputValue(field.id, opt);
                  setSubView({ kind: "form" });
                }}
                className={
                  separated
                    ? "min-h-[52px] flex-row items-center justify-between gap-3 border-t border-border px-3.5 py-2.5 active:opacity-75"
                    : "min-h-[52px] flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:opacity-75"
                }
              >
                <AppText className="min-w-0 flex-1 text-sm font-t3-medium text-foreground">
                  {field.optionLabels[opt] ?? opt}
                </AppText>
                {selected ? (
                  <SymbolView
                    name="checkmark"
                    size={15}
                    tintColorClassName="accent-foreground"
                    type="monochrome"
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    );
  };

  return (
    <Sheet
      title={sheetTitle}
      headerStyle="centered-close"
      surfaceTone="grouped"
      initialDetent={0.86}
      onBack={handleBack}
      dismissDisabled={submitting}
      onClose={() => {
        cleanupStagedFiles();
        props.onClose();
      }}
    >
      {subView.kind === "form"
        ? renderFormView()
        : subView.kind === "review"
          ? renderReviewView()
          : subView.kind === "target-picker"
            ? renderTargetPickerView()
            : subView.kind === "model-picker"
              ? renderModelPickerView()
              : subView.kind === "mode-picker"
                ? renderModePickerView()
                : renderSelectPickerView(subView.fieldId)}
    </Sheet>
  );
}

function TemplateSheetKeyboardBody(props: {
  readonly toolbar?: ReactNode;
  readonly children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);

  if (Platform.OS === "android") {
    return <KeyboardSheetBody toolbar={props.toolbar}>{props.children}</KeyboardSheetBody>;
  }

  return (
    <KeyboardAvoidingView automaticOffset behavior="padding" className="flex-1">
      <View className="flex-1">{props.children}</View>
      {props.toolbar ? (
        <View
          className="flex-row items-center gap-3 bg-sheet px-4 pt-2"
          style={{ paddingBottom: keyboardVisible ? 8 : Math.max(insets.bottom, 10) }}
        >
          {props.toolbar}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function ReviewRow(props: {
  readonly label: string;
  readonly value: string;
  readonly separated?: boolean;
}) {
  return (
    <View
      className={
        props.separated
          ? "min-h-[46px] flex-row items-center justify-between gap-3 border-t border-border px-3.5 py-2.5"
          : "min-h-[46px] flex-row items-center justify-between gap-3 px-3.5 py-2.5"
      }
    >
      <AppText className="text-xs font-t3-medium text-foreground-muted">{props.label}</AppText>
      <AppText
        numberOfLines={2}
        className="min-w-0 flex-1 text-right text-sm font-t3-medium text-foreground"
      >
        {props.value}
      </AppText>
    </View>
  );
}
