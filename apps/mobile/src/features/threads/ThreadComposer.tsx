/**
 * [INPUT]: The selected thread and project, composer draft, attachments, connection state, and window layout.
 * [OUTPUT]: The mobile editor, adaptive composer toolbar, slash menu, and send controls.
 * [POS]: Hosts the composer for existing conversations and new task drafts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
// bottega: Show the provider's name in the slash command browser.
import { composerSlashProviderName } from "@t3tools/client-runtime/bottega/composer-slash-menu";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import type { ComposerTextPaste } from "../../native/T3ComposerEditor.types";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AsyncResult } from "effect/reactivity";
import { isSkillReloadCommand } from "@t3tools/client-runtime/providerSkills";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { saveMobilePreferences } from "../../state/preferences";
import { useAtomValue } from "@effect/atom-react";
import { clampFileAttachmentUploadBytes } from "@t3tools/client-runtime/state/attachments";
import { pastedTextDisposition, replaceTextSelection } from "@t3tools/client-runtime/text-paste";
import {
  AuthOrchestrationOperateScope,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
  type EnvironmentId,
  type MessageId,
  type ModelSelection,
  type ServerConfig as T3ServerConfig,
  type UsageLimitsReport,
} from "@t3tools/contracts";
import {
  collectProviderUsageLimits,
  hasProviderUsageLimits,
  isUsageLimitsCommand,
} from "@t3tools/shared/usageLimits";
// bottega: Gate direct voice-note recording behind hidden feature flag pending product decision.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
// bottega: The composer's context-and-usage ring.
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { voiceMessageDuration } from "@t3tools/shared/speech";
import { StackActions, useFocusEffect, useNavigation } from "@react-navigation/native";
import { msg, T, useGT, useMessages } from "gt-react-native";
import type { ReactNode } from "react";
import {
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Keyboard, Platform, View } from "react-native";
import { composerImageGallery } from "../../lib/composerImageGallery";
import { filePreviewGallery } from "../../lib/filePreviewGallery";
import { FilePreviewModal, type FilePreviewSource } from "../../components/ui/FilePreviewModal";
import {
  composerAttachmentUploadBlockReason,
  composerAttachmentsStillUploading,
  composerAttachmentUploadsAtom,
} from "../../state/composer-attachment-uploads";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";
import { useUniwindTheme } from "../../lib/useUniwindTheme";
import { armAgentAwarenessLiveActivityForLocalWork } from "../agent-awareness/remoteRegistration";
import { scopedThreadKey } from "../../lib/scopedEntities";
import {
  getComposerDraftSnapshot,
  setComposerDraftText,
  composerContextImportsAtom,
  countComposerDraftAttachmentsAfterSelection,
  useComposerDraft,
  useComposerDraftResetGeneration,
} from "../../state/use-composer-drafts";
import { keptQueuedEditAttachments, type QueuedRunEdit } from "../../state/queued-run-edit";
import type { ComposerDocumentAttachment } from "../../lib/composerContext";
import { useProject, useProjects, useVisibleThreadShells } from "../../state/entities";
import { useMentionableEnvironments } from "../../state/environments";
import { useLinkedEnvironments } from "../../state/peerLinks";
import { useEnvironmentScopeDenied } from "../../state/session";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
// bottega: The native composer mounts the shared drawing editor.
import { useComposerSketch } from "../apps/sketch/useComposerSketch";
import { ComposerAttachmentButton } from "./ComposerAttachmentButton";
import {
  ComposerAttachmentStrip,
  ComposerAttachmentThumbnail,
} from "../../components/ComposerAttachmentStrip";
import { VideoPreviewModal, type VideoPreviewSource } from "../../components/ui/VideoPreviewModal";
import { ComposerEditor, type ComposerEditorHandle } from "../../components/ComposerEditor";
import {
  COMPOSER_TRANSITION_DURATION_MS,
  INLINE_EDITOR_MIN_WIDTH,
  useCompactComposerEditor,
} from "../../components/ComposerSurface";
import { fileRoutePathSegments } from "../files/filePath";
import { ComposerActionButton, ComposerInlineControl } from "../../components/ComposerToolbar";
import { formatTokens } from "@t3tools/shared/usageFormat";
import {
  composerStripAttachments,
  type DraftComposerFileAttachment,
  type ComposerMediaSource,
} from "../../lib/composerImages";
import { composerAttachmentUploadKey } from "../../lib/composerAttachmentUploadQueue";
import {
  buildModelOptions,
  findSelectedModel,
  isModelSelectionUnavailable,
  serverConfigForCwd,
} from "../../lib/modelOptions";
import { useComposerTextRole } from "../settings/appearance/useScaledTextRole";
import type { RemoteClientConnectionState } from "../../lib/connection";
// bottega: Use the vertical frosted-glass send rail on long press for both iOS and Android.
import { ComposerSendModeRail } from "../apps/workspace/ComposerSendModeRail";
import {
  composerRunsDraftLocally,
  type ActiveTurnComposerAction,
} from "@t3tools/client-runtime/state/composer-dispatch";
import type { FollowUpBehavior } from "../../lib/followUpBehavior";
import {
  resolveComposerSendPresentation,
  type ComposerSendPresentation,
} from "./composerSendPresentation";
import { useSubmitAfterNativeImages } from "./useSubmitAfterNativeImages";
import { ComposerCommandPopover } from "./ComposerCommandPopover";
import { ComposerPopoverAnchor } from "./ComposerPopoverAnchor";
import { ComposerQueuedEditAttachments } from "./ComposerQueuedEdit";
import { useComposerCommandMenu } from "./use-composer-command-menu";
import type { ComposerEnvironmentCandidate } from "@t3tools/client-runtime/composerThreadItems";
import { offersLinkedEnvironments } from "@t3tools/client-runtime/link-request";
import {
  ComposerDictationButton,
  ComposerDictationError,
  ComposerDictationLevelPill,
  VoiceWaveform,
} from "../voice-input/ComposerDictationControl";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import { rawAudioChoiceAtom } from "../voice-input/VoiceInputProvider";
import { useVoiceInputController } from "../voice-input/useVoiceInputController";
import { attachVoiceRecording } from "../voice-input/rawAudio";
import { hasEnvironmentVoiceCapture } from "../voice-input/voiceDestination";
import { resolveVoiceComposerPresentation } from "../voice-input/voiceInputPresentation";
import type { ExistingThreadSettingsRouteParams } from "./ThreadSettingsSheet";
// bottega: The Agent button shares the thread's context and compact action with its sheet.
import { IosAgentButton } from "../apps/workspace/IosAgentUsage";
import { useComposerAgentSession } from "../apps/workspace/agentSheetSession";
import type { useThreadComposerChrome } from "../apps/workspace/useThreadComposerChrome";
// bottega: Keep New Chat draft-control overlap handling and sheet search state outside the shared composer.
import { ComposerTriggerSurfaceLayout } from "../apps/composer/ComposerDraftControlsSlot";
import { useComposerTriggerSheetSearch } from "../apps/composer/useComposerTriggerSheetSearch";
// bottega: Both thread states share the editor's glass and bottom inset.
import {
  ThreadComposerDock,
  ThreadComposerSurface,
  type SettledComposerState,
} from "../apps/workspace/ThreadComposerDock";
import {
  useThreadSettingsSheetPresentation,
  type NavigationWithFinishTransitioning,
} from "./use-thread-settings-sheet-presentation";

// bottega: Android keeps its creation sheet and drawing actions on the plus button and slash menu.
const android = Platform.OS === "android";

const NO_MACHINES: ReadonlyArray<ComposerEnvironmentCandidate> = [];

export interface ThreadComposerProps {
  // bottega: Closing a thread replaces the editor while keeping its stored draft.
  readonly settled: SettledComposerState | null;
  // bottega: The feed reserves the same height that the composer draws on its first layout.
  readonly chrome: ReturnType<typeof useThreadComposerChrome>;
  readonly isDraft?: boolean;
  readonly canOperateThread: boolean;
  readonly placeholder: string;
  /** The provider's predicted next prompt; a space typed into the empty composer inserts it. */
  readonly promptSuggestion?: string | null;
  readonly contentMaxWidth?: number;
  readonly draftControls?: ReactNode;
  readonly bottomInset?: number;
  readonly connectionState: RemoteClientConnectionState;
  readonly environmentLabel: string | null;
  readonly selectedThread: EnvironmentThreadShell;
  readonly reportedModelSelection?: ModelSelection | null;
  readonly hasCompactableConversation: boolean;
  /** Set while the next send compacts the thread first. */
  readonly compactBeforeSend?: {
    readonly tokens: number;
    readonly keepFullHistory: boolean;
    readonly toggleKeepFullHistory: () => void;
  } | null;
  /** Arms a fresh session for the next message; absent where `/clear` is unavailable. */
  readonly onFreshSession?: () => void;
  readonly offersSideChat?: boolean;
  readonly serverConfig: T3ServerConfig | null;
  readonly queueCount: number;
  readonly activeThreadBusy: boolean;
  /** Sending declines a pending approval and redirects the agent, so `/side` is plain text. */
  readonly redirectsApproval: boolean;
  readonly canStopThread: boolean;
  readonly environmentId: EnvironmentId;
  readonly projectCwd: string | null;
  readonly sendBlockedReason?: string | null;
  readonly interactionLocked?: boolean;
  readonly draftKey?: string;
  readonly queuedEdit?: {
    readonly edit: QueuedRunEdit;
    readonly saving: boolean;
    readonly onRemoveExistingAttachment: (attachmentId: string) => void;
  } | null;
  readonly followUpBehavior: FollowUpBehavior;
  readonly canSteerActiveTurn: boolean;
  readonly hidden: boolean;
  readonly editorRef?: RefObject<ComposerEditorHandle | null>;
  readonly onChangeDraftMessage: (value: string) => void;
  readonly onPickDraftMedia: (source: ComposerMediaSource) => Promise<void>;
  readonly onPickDraftFiles: () => Promise<void>;
  readonly onNativePasteImages: (uris: ReadonlyArray<string>) => Promise<boolean>;
  readonly onNativePasteText: (paste: ComposerTextPaste) => Promise<void>;
  readonly onRemoveDraftImage: (imageId: string) => void;
  readonly onStopThread: () => void;
  /** Present while the thread's queue is held. */
  readonly onResumeQueue: (() => Promise<void>) | null;
  /** `stillSendable` reports whether the draft is unchanged after any wait before sending. */
  readonly onSendMessage: (
    followUp?: ActiveTurnComposerAction,
    stillSendable?: () => boolean,
  ) => Promise<MessageId | null>;
  readonly onShowUsageLimits: (report: UsageLimitsReport | null) => void;
  // bottega: Context window and compaction for the composer's context-and-usage ring.
  readonly contextUsage?: {
    readonly contextWindow: ContextWindowSnapshot | null;
    readonly isCompacting: boolean;
    readonly onCompact: (() => void) | null;
  };
  readonly canSwitchProvider: boolean;
  readonly onHeightChange?: (height: number) => void;
  readonly onEditorFocusChange?: (focused: boolean) => void;
}

const COMPOSER_ATTACHMENT_ENTERING =
  Platform.OS === "android"
    ? FadeIn.duration(160)
    : FadeIn.delay(COMPOSER_TRANSITION_DURATION_MS).duration(160).reduceMotion(ReduceMotion.System);

const FOLLOW_UP_ACTION_LABEL = {
  queue: msg({ context: "verb, send after the current turn" })`Queue`,
  steer: msg("Steer now"),
  restart: msg("Restart turn"),
} as const;

const FOLLOW_UP_ACTION_SUBTITLE = {
  queue: msg("Run after the current turn"),
  steer: msg("Interrupt what the agent is doing"),
  restart: msg("Start the turn over with this message"),
} as const;

function SendActionButton(props: {
  readonly size?: "regular" | "large";
  readonly accessibilityLabel: string;
  readonly presentation: ComposerSendPresentation;
  readonly disabled: boolean;
  readonly onSend: (followUp?: ActiveTurnComposerAction) => void;
}) {
  const { presentation } = props;
  const gt = useGT();
  const m = useMessages();
  const button = (
    <ComposerActionButton
      accessibilityLabel={props.accessibilityLabel}
      size={props.size}
      icon={presentation.icon}
      variant="primary"
      disabled={props.disabled}
      onPress={() => props.onSend()}
    />
  );
  if (!presentation.offersFollowUpChoice || presentation.action === null || props.disabled) {
    return button;
  }
  const actions = [presentation.action, presentation.alternate].filter(
    (action): action is ActiveTurnComposerAction => action !== null,
  );
  // bottega: Present the vertical icon-puck send rail on long press instead of the native context menu.
  return (
    <ComposerSendModeRail
      size={props.size}
      icon={presentation.icon}
      accessibilityLabel={props.accessibilityLabel}
      menuAccessibilityLabel={gt`Choose how to send this message`}
      options={actions.map((action) => ({
        id: action,
        title: m(FOLLOW_UP_ACTION_LABEL[action]),
        subtitle: m(FOLLOW_UP_ACTION_SUBTITLE[action]),
        isDefault: action === presentation.action,
      }))}
      onPressPrimary={() => props.onSend()}
      onSelect={props.onSend}
    />
  );
}

export const ThreadComposer = function ThreadComposer(props: ThreadComposerProps) {
  // bottega: Mount the editor only when the thread accepts messages.
  const navigation = useNavigation();
  return (
    <ThreadComposerDock
      settled={props.settled}
      chrome={props.chrome}
      bottomInset={props.bottomInset}
      contentMaxWidth={props.contentMaxWidth}
      onHeightChange={props.onHeightChange}
      onFocusEditor={() => {
        if (!props.hidden && navigation.isFocused()) props.editorRef?.current?.focus();
      }}
    >
      <EditableThreadComposer {...props} />
    </ThreadComposerDock>
  );
};

function EditableThreadComposer(props: ThreadComposerProps) {
  const gt = useGT();
  const messages = useMessages();
  const composerProject = scopeProjectRef(props.environmentId, props.selectedThread.projectId);
  const project = useProject(composerProject);
  const projects = useProjects();
  const theme = useUniwindTheme();
  const navigation = useNavigation();
  const foregroundColor = theme["--color-foreground"];
  const bodyText = useComposerTextRole();
  const fallbackInputRef = useRef<ComposerEditorHandle>(null);
  const inputRef = props.editorRef ?? fallbackInputRef;
  const [isFocused, setIsFocused] = useState(false);
  // bottega: Measure composer height so the trigger menu fits above the soft keyboard without clipping.
  const [composerHeight, setComposerHeight] = useState(0);
  const pendingPastedTextAttachmentCountRef = useRef(0);
  const pendingNativeImagePasteCountRef = useRef(0);
  const [pendingNativeImageCount, setPendingNativeImageCount] = useState(0);
  const [pendingPastedTextAttachmentCount, setPendingPastedTextAttachmentCount] = useState(0);
  const settingsRoutePresentedRef = useRef(false);
  // bottega: Identify the composer session that presents the Agent sheet.
  const agentSessionId = useId();
  const settingsSheetPresentation = useThreadSettingsSheetPresentation({
    editorRef: inputRef,
    onPresent: () => {
      if (settingsRoutePresentedRef.current) return;
      settingsRoutePresentedRef.current = true;
      // bottega: The Agent sheet reads live usage and compact actions from the composer that presented it.
      const origin = { agent: { sessionId: agentSessionId } };
      // The draft composer edits the new-task flow, which owns its own settings route.
      navigation.dispatch(
        props.isDraft
          ? StackActions.push("NewTaskThreadSettings", origin)
          : StackActions.push("ThreadSettingsSheet", {
              environmentId: props.environmentId,
              threadId: props.selectedThread.id,
              draftKey: composerDraftKey,
              ...origin,
            } satisfies ExistingThreadSettingsRouteParams),
      );
    },
  });
  // bottega: A draft or queued edit has its own settings but no live conversation to compact.
  const agentContext = !props.isDraft && !props.queuedEdit ? (props.contextUsage ?? null) : null;
  useComposerAgentSession(agentSessionId, settingsSheetPresentation.isActive, agentContext);
  const disposeSettingsSheetPresentation = useEffectEvent(settingsSheetPresentation.dispose);
  const wasExpandedBeforePreviewRef = useRef(false);
  const inFlightThreadIdsRef = useRef(new Set<string>());

  const [previewFile, setPreviewFile] = useState<FilePreviewSource | null>(null);
  const [previewVideo, setPreviewVideo] = useState<VideoPreviewSource | null>(null);
  const composerOwnerKey = scopedThreadKey(props.environmentId, props.selectedThread.id);
  const composerDraftKey = props.draftKey ?? composerOwnerKey;
  const readResetGeneration = useComposerDraftResetGeneration(composerDraftKey);
  const {
    text: draftMessage,
    attachments: draftAttachments,
    context: draftContext,
  } = useComposerDraft(composerDraftKey);
  const queuedEdit = props.queuedEdit ?? null;
  const queuedEditAttachments =
    queuedEdit === null ? [] : keptQueuedEditAttachments(queuedEdit.edit, draftContext);
  const hasContent =
    draftMessage.trim().length > 0 ||
    draftAttachments.length > 0 ||
    queuedEditAttachments.length > 0;
  const showStopAction = !hasContent && props.canStopThread && queuedEdit === null;
  const onResumeQueue = props.onResumeQueue;
  const [resumingQueue, setResumingQueue] = useState(false);
  const showResumeAction =
    !hasContent && !showStopAction && queuedEdit === null && onResumeQueue !== null;
  const handleResumeQueue = async () => {
    if (resumingQueue || onResumeQueue === null) return;
    setResumingQueue(true);
    await onResumeQueue();
    setResumingQueue(false);
  };

  const operateDenied = useEnvironmentScopeDenied(
    props.environmentId,
    AuthOrchestrationOperateScope,
  );
  const uploadStates = useAtomValue(composerAttachmentUploadsAtom);
  const stripAttachments = composerStripAttachments(
    draftAttachments,
    (attachment) => uploadStates[composerAttachmentUploadKey(props.environmentId, attachment.id)],
  );
  const attachmentsUploading =
    props.connectionState === "connected" &&
    composerAttachmentsStillUploading({
      environmentId: props.environmentId,
      attachments: draftAttachments,
      serverConfig: props.serverConfig,
      states: uploadStates,
    });
  const currentModelSelection = props.selectedThread.modelSelection;
  const workspaceConfig = serverConfigForCwd(props.serverConfig, props.projectCwd);
  const modelUnavailable =
    props.connectionState === "connected" &&
    isModelSelectionUnavailable(
      workspaceConfig,
      currentModelSelection,
      props.selectedThread.projectId,
    );
  const selectedProviderStatus =
    workspaceConfig?.providers.find((p) => p.instanceId === currentModelSelection.instanceId) ??
    null;
  const openDraftDocument = (attachment: ComposerDocumentAttachment) => {
    Keyboard.dismiss();
    navigation.navigate("ThreadAttachment", {
      environmentId: String(props.environmentId),
      threadId: String(props.selectedThread.id),
      attachmentId: attachment.attachmentId,
      name: attachment.name,
      mimeType: attachment.mimeType,
      sizeBytes: String(attachment.sizeBytes),
      draftKey: composerDraftKey,
    });
  };
  const { onSendMessage, onChangeDraftMessage, onShowUsageLimits } = props;
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  // Updating a queued message saves `/usage-limits` as its text.
  const usageLimitsOffered =
    queuedEdit === null &&
    selectedProviderStatus !== null &&
    hasProviderUsageLimits(
      selectedProviderStatus.driver,
      props.serverConfig?.providers ?? [],
      props.serverConfig?.usageLimitSources ?? [],
    );
  const draftRunsLocally = composerRunsDraftLocally({
    text: draftMessage,
    holdsOnlyText: draftAttachments.length === 0,
    // A redirect's text answers its approval, so `/side` there is that text.
    sideChat: !props.redirectsApproval,
    usageLimits: usageLimitsOffered,
    codexFeedback: selectedProviderStatus?.driver === "codex",
    freshSession: props.onFreshSession !== undefined && draftContext === undefined,
  });
  const sendPresentation = resolveComposerSendPresentation(
    {
      editingQueuedMessage: queuedEdit !== null,
      running: props.activeThreadBusy && !draftRunsLocally,
      canSteer: props.canSteerActiveTurn,
      followUpBehavior: props.followUpBehavior,
      deliveryDeferred:
        !draftRunsLocally &&
        (props.connectionState !== "connected" || props.queueCount > 0 || attachmentsUploading),
    },
    messages,
  );
  const sendLabel = sendPresentation.label;
  const openUsageLimits = useCallback(() => {
    const report = collectProviderUsageLimits(
      currentModelSelection.instanceId,
      props.serverConfig?.providers ?? [],
      props.serverConfig?.usageLimitSources ?? [],
      Date.now(),
      currentModelSelection.model,
    );
    onShowUsageLimits(report);
    if (!report) {
      Dialog.alert(
        gt`Usage limits unavailable`,
        gt`This provider does not currently report limits.`,
      );
    }
    return report !== null;
  }, [currentModelSelection, props.serverConfig, onShowUsageLimits, gt]);

  const mentionableEnvironments = useMentionableEnvironments();
  // Mentions name any model for the agent, so they aren't limited to models this thread can switch to.
  const mentionModelOptions = buildModelOptions(
    props.serverConfig,
    currentModelSelection,
    undefined,
    props.selectedThread.projectId,
  );
  // bottega: Local drafts also accept drawings while the host is offline.
  const sketchAvailable =
    android && !props.hidden && (props.canOperateThread || props.connectionState !== "connected");
  // bottega: Track expanded trigger sheet search queries scoped to this composer draft.
  const sheetSearch = useComposerTriggerSheetSearch(composerDraftKey);
  const composerMenu = useComposerCommandMenu({
    projects,
    draftMessage: draftMessage,
    ownerKey: composerDraftKey,
    environmentId: props.environmentId,
    threadShells: useVisibleThreadShells(),
    environments: offersLinkedEnvironments(props.serverConfig)
      ? mentionableEnvironments
      : NO_MACHINES,
    linkedEnvironments: useLinkedEnvironments(props.environmentId),
    currentThreadId: props.selectedThread.id,
    projectCwd: props.projectCwd,
    pullRequestProjectId: props.serverConfig ? (project?.id ?? null) : null,
    pullRequestRepository: project?.repositoryIdentity?.displayName ?? null,
    threadPullRequests: props.selectedThread.pullRequests,
    selectedProviderStatus,
    hasThread: !props.isDraft,
    hasCompactableConversation: props.hasCompactableConversation,
    onChangeDraftMessage: props.onChangeDraftMessage,
    offersUsageLimits: usageLimitsOffered,
    onUsageLimits:
      usageLimitsOffered && draftAttachments.length === 0 ? openUsageLimits : undefined,
    onOpenModelPicker: settingsSheetPresentation.open,
    modelOptions: mentionModelOptions,
    modelProviders: props.serverConfig?.providers,
    ...(props.onFreshSession === undefined ? {} : { onFreshSession: props.onFreshSession }),
    offersSideChat: props.offersSideChat === true,
    // bottega: Both iOS and Android use the unified @ and / command directory.
    slashActions: { project: composerProject, canSketch: sketchAvailable },
    // bottega: Drive suggestion filtering from the expanded trigger sheet's search bar when active.
    searchQueryOverride: sheetSearch.query,
  });
  const rawAudioEnabled = useAtomValue(rawAudioChoiceAtom);
  const showingAudioHint = useRef(false);
  const closeInspectorSheet = use(InspectorSheetContext);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const maxAudioBytes =
    props.serverConfig?.environment.capabilities.fileAttachments?.maxUploadBytes;
  // bottega: Gate direct voice-note recording behind hidden feature flag pending product decision.
  const acceptsAudio =
    !isHidden("voice-model-audio-notes") &&
    hasEnvironmentVoiceCapture &&
    maxAudioBytes !== undefined &&
    findSelectedModel(selectedProviderStatus ?? undefined, currentModelSelection.model)
      ?.supportsAudioInput === true;
  const composerLocked = props.interactionLocked === true || queuedEdit?.saving === true;
  const voiceInput = useVoiceInputController({
    disabled: composerLocked,
    ownerKey: composerDraftKey,
    recordingHandler:
      acceptsAudio && rawAudioEnabled
        ? (uri, { signal }) =>
            attachVoiceRecording({
              draftKey: composerDraftKey,
              uri,
              signal,
              maxBytes: maxAudioBytes,
              existingCount: queuedEditAttachments.length,
            })
        : null,
    label: props.selectedThread.title || gt`Untitled thread`,
    readDraftMessage: () => getComposerDraftSnapshot(composerDraftKey).text,
    selection: composerMenu.selection,
    hidden: props.hidden,
    onChangeDraftMessage: (text) => setComposerDraftText(composerDraftKey, text),
    onChangeSelection: composerMenu.onSelectionChange,
  });
  const startVoiceInput = () => {
    if (showingAudioHint.current) return;
    if (!acceptsAudio || rawAudioEnabled !== undefined) return voiceInput.start();
    showingAudioHint.current = true;
    const dismiss = () => {
      showingAudioHint.current = false;
    };
    void savePreferences({ rawAudioEnabled: false });
    Dialog.alert(
      gt`Raw audio`,
      gt`This model accepts audio. You can turn on raw audio in Voice settings.`,
      [
        { text: gt`Cancel`, style: "cancel", onPress: dismiss },
        {
          text: gt`Voice settings`,
          onPress: () => {
            dismiss();
            const openVoice = () => navigation.navigate("SettingsVoice");
            if (closeInspectorSheet) closeInspectorSheet(openVoice);
            else openVoice();
          },
        },
        {
          text: gt`Start dictation`,
          onPress: () => {
            dismiss();
            voiceInput.start();
          },
        },
      ],
      { onDismiss: dismiss },
    );
  };
  const isSubmissionLocked = composerLocked || voiceInput.blocksSubmission;
  const sketchEnabled = sketchAvailable && !isSubmissionLocked;
  const sketch = useComposerSketch({
    key: composerDraftKey,
    environmentId: props.environmentId,
    enabled: sketchEnabled,
    queued:
      queuedEdit === null ? null : { ...queuedEdit, existingAttachments: queuedEditAttachments },
  });
  const onSlashAttachmentAction = (action: "attach" | "sketch") => {
    if (action === "sketch") sketch.create();
    else if (props.serverConfig?.environment.capabilities?.fileAttachments)
      void props.onPickDraftFiles();
    else void props.onPickDraftMedia("library");
  };
  const voicePresentation = resolveVoiceComposerPresentation(
    voiceInput.state,
    messages,
    voiceInput.rawAudio,
  );
  const isRecordingDictation = voiceInput.state.phase === "recording";
  // The bars stand in for an empty draft until the transcript lands, so stopping never flashes the
  // placeholder. A draft that already had text stays readable, and its level floats above instead.
  const dictationCoversDraft =
    !voiceInput.draftHadText &&
    (isRecordingDictation ||
      voiceInput.state.phase === "transcribing" ||
      voiceInput.state.phase === "post-processing");
  const dictationLevelFloats =
    voiceInput.draftHadText && (isRecordingDictation || voiceInput.state.phase === "transcribing");
  // The spoken message is the content, so Send takes the slot an empty draft gives to Stop or Resume.
  const dictationOwnsSend = isRecordingDictation || voiceInput.sendPending;
  const isExpanded = isFocused || settingsSheetPresentation.keepsComposerExpanded;
  // bottega: Use the shared composer dimensions for the glass outline and toolbar.
  const { usesLargeControls } = props.chrome;
  const showAttachmentStrip =
    isExpanded ||
    stripAttachments.some((attachment) => voiceMessageDuration(attachment) !== null) ||
    queuedEditAttachments.some((attachment) => voiceMessageDuration(attachment) !== null);
  const offeredPromptSuggestion =
    draftMessage.length === 0 ? (props.promptSuggestion ?? null) : null;
  const firstLineHeight = Math.ceil(bodyText.lineHeight);
  const editorPlaceholder = offeredPromptSuggestion ?? props.placeholder;
  const editorPlaceholderHint = offeredPromptSuggestion === null ? undefined : gt`Space to use`;
  const [compactRowWidth, setCompactRowWidth] = useState(0);
  const compactAttachmentLimit = compactRowWidth >= 500 ? 3 : 1;
  // Animate only while typing; a thread switch or restored draft lands in place.
  const compactEditor = useCompactComposerEditor(
    bodyText,
    draftMessage.length > 0 || offeredPromptSuggestion !== null,
    Platform.OS === "ios" && isFocused,
  );
  const hasEditingAttachments =
    queuedEditAttachments.length > 0 || stripAttachments.length > 0 || pendingNativeImageCount > 0;
  const attachmentBlockReason = composerAttachmentUploadBlockReason(
    {
      environmentId: props.environmentId,
      attachments: draftAttachments,
      connected: props.connectionState === "connected",
      serverConfig: props.serverConfig,
      states: uploadStates,
    },
    messages,
  );
  const contextImports = useAtomValue(composerContextImportsAtom);
  const sendBlockedReason =
    (queuedEdit?.saving === true ? gt`Saving…` : null) ??
    props.sendBlockedReason ??
    (pendingPastedTextAttachmentCount > 0 ? gt`Attaching pasted text` : null) ??
    attachmentBlockReason;
  // Dictation adds the content and lifts its own lock before the queued send runs.
  const canSendAfterDictation =
    (props.canOperateThread || props.connectionState !== "connected") &&
    !contextImports[composerDraftKey] &&
    props.interactionLocked !== true &&
    queuedEdit?.saving !== true &&
    sendBlockedReason === null &&
    !modelUnavailable;
  const canSend = canSendAfterDictation && hasContent && !isSubmissionLocked;
  const canTapSend = isRecordingDictation
    ? canSendAfterDictation && !voiceInput.sendPending && !voiceInput.rawAudio
    : canSend;

  // A pending sheet presentation or focus restore has no composer left to act on.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- disposes the pending settings sheet presentation and focus restore on unmount
  useEffect(() => () => disposeSettingsSheetPresentation(), []);

  const onPressPreview = (source: FilePreviewSource) => {
    wasExpandedBeforePreviewRef.current = isFocused;
    setPreviewVideo(null);
    setPreviewFile(
      (current) =>
        current ?? {
          ...source,
          gallery: filePreviewGallery(source, composerImageGallery(draftAttachments)),
        },
    );
  };

  const closePreview = () => {
    setPreviewFile(null);
    setPreviewVideo(null);
    if (wasExpandedBeforePreviewRef.current) {
      setTimeout(() => {
        if (navigation.isFocused()) inputRef.current?.focus();
      }, 100);
    }
  };

  const onPressVideo = (attachment: DraftComposerFileAttachment, sourceIdentifier: string) => {
    wasExpandedBeforePreviewRef.current = isFocused;
    setPreviewFile(null);
    setPreviewVideo((current) => current ?? { type: "local", attachment, sourceIdentifier });
  };

  const onEditorFocusChange = props.onEditorFocusChange;
  const handleFocus = () => {
    setIsFocused(true);
    settingsSheetPresentation.onEditorFocusChange(true);
    onEditorFocusChange?.(true);
  };

  const handleBlur = () => {
    setIsFocused(false);
    settingsSheetPresentation.onEditorFocusChange(false);
    onEditorFocusChange?.(false);
  };
  const handleSend = async (followUp?: ActiveTurnComposerAction) => {
    if (isSubmissionLocked || sendBlockedReason !== null) return;
    // Sending now would leave a still-converting pasted image out of the turn, so wait for it.
    if (nativeImageSubmit.deferSend(followUp)) return;
    if (pendingPastedTextAttachmentCountRef.current > 0) return;
    if (usageLimitsOffered && isUsageLimitsCommand(draftMessage) && draftAttachments.length === 0) {
      if (openUsageLimits()) onChangeDraftMessage("");
      return;
    }
    const threadKey = scopedThreadKey(props.environmentId, props.selectedThread.id);
    if (inFlightThreadIdsRef.current.has(threadKey)) return;
    inFlightThreadIdsRef.current.add(threadKey);
    await inputRef.current?.flushPendingInput();
    const draftAtSend = getComposerDraftSnapshot(composerDraftKey);
    const stillSendable = () => {
      const draft = getComposerDraftSnapshot(composerDraftKey);
      return (
        pendingPastedTextAttachmentCountRef.current === 0 &&
        pendingNativeImagePasteCountRef.current === 0 &&
        draft.text === draftAtSend.text &&
        draft.attachments.length === draftAtSend.attachments.length &&
        draft.attachments.every(
          (attachment, index) => attachment.id === draftAtSend.attachments[index]?.id,
        )
      );
    };
    const sent = await settlePromise(() => onSendMessage(followUp, stillSendable));
    inFlightThreadIdsRef.current.delete(threadKey);
    if (AsyncResult.isFailure(sent)) {
      console.error("[composer] send failed", squashAtomCommandFailure(sent));
      return;
    }
    if (sent.value === null) return;
    if (isSkillReloadCommand(draftAtSend.text) && props.projectCwd) {
      void refreshProviders({
        environmentId: props.environmentId,
        input: {
          instanceId: currentModelSelection.instanceId,
          cwd: props.projectCwd,
          fresh: true,
        },
      });
    }
    // Arm after send so preference reads and native Activity startup do not delay tap-frame feedback.
    armAgentAwarenessLiveActivityForLocalWork({
      environmentId: props.environmentId,
      threadTitle: props.selectedThread.title,
      projectTitle: props.environmentLabel ?? BOTTEGA_NAME,
    });
  };

  const nativeImageSubmit = useSubmitAfterNativeImages({
    draftKey: composerDraftKey,
    readResetGeneration,
    blocked: isSubmissionLocked || sendBlockedReason !== null,
    onPasteImages: props.onNativePasteImages,
    onSubmit: (followUp) => void handleSend(followUp),
  });

  const [releasedDictationSend, setReleasedDictationSend] = useState<{
    readonly draftKey: string;
    readonly followUp?: ActiveTurnComposerAction;
  } | null>(null);
  const consumedDictationSend = useRef<object | null>(null);
  const sendAfterDictation = useEffectEvent((followUp?: ActiveTurnComposerAction) => {
    if (canSend) void handleSend(followUp);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sends from the render where the voice session has committed the transcript to the draft and released its lock
  useEffect(() => {
    if (
      !releasedDictationSend ||
      voiceInput.blocksSubmission ||
      consumedDictationSend.current === releasedDictationSend
    ) {
      return;
    }
    consumedDictationSend.current = releasedDictationSend;
    // The composer may show another draft by now; that draft was never the one dictated into.
    if (releasedDictationSend.draftKey !== composerDraftKey) return;
    sendAfterDictation(releasedDictationSend.followUp);
  }, [composerDraftKey, releasedDictationSend, voiceInput.blocksSubmission]);
  const handleDictationSend = (followUp?: ActiveTurnComposerAction) => {
    if (!canSendAfterDictation) return;
    const draftKey = composerDraftKey;
    voiceInput.queueSend(() => setReleasedDictationSend({ draftKey, followUp }));
  };

  const lockedProviderInstanceId = props.canSwitchProvider
    ? undefined
    : currentModelSelection.instanceId;
  const modelOptions = buildModelOptions(
    workspaceConfig,
    currentModelSelection,
    lockedProviderInstanceId,
    props.selectedThread.projectId,
  );
  const currentModelOption =
    modelOptions.find(
      (option) =>
        option.selection.instanceId === currentModelSelection.instanceId &&
        option.selection.model === currentModelSelection.model,
    ) ?? null;
  useFocusEffect(() => {
    if (!settingsRoutePresentedRef.current) {
      return;
    }

    settingsRoutePresentedRef.current = false;
    settingsSheetPresentation.onDismissed();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the native stack's finishTransitioning event to restore the keyboard after a sheet dismisses
  useEffect(
    () =>
      // The native-stack patch exposes UIKit dismissal completion; restore the keyboard then.
      (navigation as unknown as NavigationWithFinishTransitioning).addListener(
        "finishTransitioning",
        settingsSheetPresentation.onStackTransitionsFinished,
      ),
    [navigation, settingsSheetPresentation.onStackTransitionsFinished],
  );

  // Removable attachments: inside the card, or above the focused one-row composer.
  const editingAttachments = hasEditingAttachments ? (
    <>
      {queuedEdit !== null && queuedEditAttachments.length > 0 ? (
        <Animated.View
          className="px-[14px] pb-2.5 pt-2"
          entering={COMPOSER_ATTACHMENT_ENTERING}
          exiting={FadeOut.duration(120)}
        >
          <ComposerQueuedEditAttachments
            environmentId={props.environmentId}
            attachments={queuedEditAttachments}
            disabled={android ? !sketchEnabled : isSubmissionLocked}
            onEditSketch={android ? sketch.editQueued : undefined}
            onRemove={queuedEdit.onRemoveExistingAttachment}
          />
        </Animated.View>
      ) : null}
      {stripAttachments.length > 0 || pendingNativeImageCount > 0 ? (
        <Animated.View
          className="px-[14px] pb-2.5 pt-2"
          entering={COMPOSER_ATTACHMENT_ENTERING}
          exiting={FadeOut.duration(120)}
        >
          <ComposerAttachmentStrip
            environmentId={props.environmentId}
            attachments={stripAttachments}
            pendingImageCount={pendingNativeImageCount}
            onRemove={isSubmissionLocked ? () => undefined : props.onRemoveDraftImage}
            onEditSketch={sketchEnabled ? sketch.edit : undefined}
            onPressPreview={isSubmissionLocked ? undefined : onPressPreview}
            onPressVideo={isSubmissionLocked ? undefined : onPressVideo}
            onPressDocument={
              isSubmissionLocked
                ? undefined
                : (attachment) =>
                    openDraftDocument({
                      attachmentId: attachment.id,
                      name: attachment.name,
                      mimeType: attachment.mimeType,
                      sizeBytes: attachment.sizeBytes,
                    })
            }
          />
        </Animated.View>
      ) : null}
    </>
  ) : null;

  // bottega: A single 44-point target surrounds the Agent icon with the usage ring on iOS and Android.
  const modelControl = (
    <IosAgentButton
      size={usesLargeControls ? "large" : "regular"}
      selection={currentModelSelection}
      option={currentModelOption}
      provider={selectedProviderStatus}
      config={props.serverConfig}
      contextWindow={agentContext?.contextWindow ?? null}
      onPress={settingsSheetPresentation.open}
    />
  );

  const compactBeforeSend =
    props.compactBeforeSend && !showResumeAction && queuedEdit === null
      ? props.compactBeforeSend
      : null;
  const compactTokens = compactBeforeSend ? formatTokens(compactBeforeSend.tokens) : null;
  const compactControl =
    compactBeforeSend && compactTokens !== null ? (
      <ComposerInlineControl
        size={usesLargeControls ? "large" : "regular"}
        icon="arrow.down.right.and.arrow.up.left"
        label={compactTokens}
        selected={!compactBeforeSend.keepFullHistory}
        showChevron={false}
        disabled={!props.canOperateThread}
        accessibilityLabel={
          compactBeforeSend.keepFullHistory
            ? gt`Next send keeps all ${{ tokens: compactTokens }} tokens of history`
            : gt`Next send compacts ${{ tokens: compactTokens }} tokens of history first`
        }
        accessibilityHint={
          compactBeforeSend.keepFullHistory ? gt`Compacts first` : gt`Keeps the full history`
        }
        onPress={compactBeforeSend.toggleKeepFullHistory}
      />
    ) : null;

  return (
    <>
      {/* bottega: Anchor the command popover directly to the composer surface and fade draft controls while covered. */}
      <ComposerTriggerSurfaceLayout
        maxWidth={props.contentMaxWidth}
        draftControls={props.draftControls}
        onComposerHeightChange={(next) =>
          setComposerHeight((current) => (current === next ? current : next))
        }
        popover={
          !isSubmissionLocked && composerMenu.trigger ? (
            <ComposerPopoverAnchor>
              <ComposerCommandPopover
                key={`${composerDraftKey}:${selectedProviderStatus?.instanceId ?? ""}:${composerMenu.trigger.kind}:${composerMenu.trigger.rangeStart}`}
                items={composerMenu.items}
                triggerKind={composerMenu.trigger.kind}
                triggerQuery={composerMenu.trigger.query}
                atMessageStart={composerMenu.trigger.rangeStart === 0}
                scopeKey={composerMenu.scopeKey}
                providerName={composerSlashProviderName(selectedProviderStatus)}
                composerHeight={composerHeight}
                editorFocused={isFocused}
                sheetSearchQuery={sheetSearch.query}
                onSheetSearchQueryChange={sheetSearch.setQuery}
                onDismissEditor={() => inputRef.current?.blur()}
                isLoading={composerMenu.isLoading}
                error={composerMenu.error}
                onSelect={(item) => composerMenu.onSelect(item, onSlashAttachmentAction)}
              />
            </ComposerPopoverAnchor>
          ) : dictationLevelFloats ? (
            <ComposerPopoverAnchor passthrough>
              <ComposerDictationLevelPill audioLevels={voiceInput.audioLevels} />
            </ComposerPopoverAnchor>
          ) : null
        }
      >
        {selectedProviderStatus?.compatibilityAdvisory?.message &&
        (selectedProviderStatus.compatibilityAdvisory.status === "unsupported" ||
          selectedProviderStatus.compatibilityAdvisory.status === "broken") ? (
          <Text
            accessibilityRole={
              selectedProviderStatus.compatibilityAdvisory.status === "broken" ? "alert" : undefined
            }
            accessibilityLiveRegion={
              selectedProviderStatus.compatibilityAdvisory.status === "broken"
                ? "assertive"
                : "polite"
            }
            className={
              selectedProviderStatus.compatibilityAdvisory.status === "broken"
                ? "bg-danger px-3 py-2 text-xs text-danger-foreground"
                : "px-3 py-2 text-xs text-foreground"
            }
          >
            {selectedProviderStatus.compatibilityAdvisory.message}
          </Text>
        ) : null}
        {modelUnavailable ? (
          <Button
            label={gt`Model unavailable. Open model settings.`}
            tone="text"
            onPress={settingsSheetPresentation.open}
          />
        ) : null}

        <ThreadComposerSurface chrome={props.chrome}>
          <ComposerDictationError
            error={voiceInput.state.phase === "error" ? voiceInput.state.error : null}
            onDismiss={voiceInput.cancel}
          />
          {showAttachmentStrip ? editingAttachments : null}
          {attachmentBlockReason !== null ? (
            <View className="flex-row items-center gap-1.5 px-4 py-1.5">
              <SymbolView
                name="exclamationmark.triangle"
                size={13}
                tintColorClassName="accent-warning-foreground"
                type="monochrome"
              />
              <Text
                accessibilityRole="alert"
                className="min-w-0 flex-1 text-xs text-warning-foreground"
              >
                {attachmentBlockReason}
              </Text>
            </View>
          ) : null}
          <View
            onLayout={(event) => {
              compactEditor.onRowLayout(event);
              setCompactRowWidth(event.nativeEvent.layout.width);
            }}
          >
            <View className="flex-row items-end">
              <ComposerAttachmentButton
                size={usesLargeControls ? "large" : "regular"}
                disabled={isSubmissionLocked}
                supportsFiles={props.serverConfig !== null}
                {...(android
                  ? { skillDraft: { key: composerDraftKey, project: composerProject } }
                  : {})}
                onSketch={sketchEnabled ? sketch.create : undefined}
                onPickMedia={props.onPickDraftMedia}
                onPickFiles={props.onPickDraftFiles}
              />
              <Animated.View
                className="min-w-0 flex-1"
                onLayout={compactEditor.onEditorLayout}
                style={[
                  {
                    minWidth:
                      compactEditor.isExpanded ||
                      stripAttachments.length > 0 ||
                      compactControl !== null
                        ? 0
                        : INLINE_EDITOR_MIN_WIDTH,
                  },
                  compactEditor.containerStyle,
                  compactEditor.isExpanded ? { flex: 0, width: 0 } : undefined,
                ]}
              ></Animated.View>
              {/* TalkBack orders siblings by position; outside this row the editor reads after Send. */}
              <Animated.View
                accessible={dictationCoversDraft || undefined}
                // The editor is locked here, so the label names the dictation state, not a typing hint.
                accessibilityLabel={
                  dictationCoversDraft
                    ? (voicePresentation.statusLabel ?? editorPlaceholder)
                    : undefined
                }
                style={compactEditor.editorStyle}
              >
                {/* Keep the editor mounted at opacity 0 under the bars so its draft, height, and focus stay intact. */}
                <View
                  collapsable={false}
                  accessibilityElementsHidden={dictationCoversDraft}
                  importantForAccessibility={dictationCoversDraft ? "no-hide-descendants" : "auto"}
                  pointerEvents={dictationCoversDraft ? "none" : "auto"}
                  style={{ flex: 1, minHeight: 0, opacity: dictationCoversDraft ? 0 : 1 }}
                >
                  <ComposerEditor
                    hidden={props.hidden}
                    draftKey={composerDraftKey}
                    environmentId={props.environmentId}
                    // bottega: Pass active project and worktree for Design ./DESIGN.md detection.
                    projectId={props.selectedThread.projectId}
                    worktreePath={props.selectedThread.worktreePath}
                    onOpenMention={(path) => {
                      Keyboard.dismiss();
                      if (props.isDraft) {
                        navigation.navigate("NewTaskFile", {
                          environmentId: String(props.environmentId),
                          cwd: props.projectCwd ?? undefined,
                          path: fileRoutePathSegments(path),
                        });
                      } else {
                        navigation.navigate("ThreadFile", {
                          environmentId: String(props.environmentId),
                          threadId: String(props.selectedThread.id),
                          path: fileRoutePathSegments(path),
                        });
                      }
                    }}
                    onOpenAttachment={openDraftDocument}
                    chipsInert={!isExpanded}
                    onInertChipPress={() => inputRef.current?.focus()}
                    ref={inputRef}
                    multiline
                    value={draftMessage}
                    // The save uses a draft snapshot; further typing would be discarded on success.
                    readOnly={isSubmissionLocked}
                    skills={composerMenu.skills}
                    selection={composerMenu.selection}
                    onChangeText={(text) => {
                      if (isSubmissionLocked) return;
                      // Mobile has no Tab key; a leading space has no other use in an empty draft.
                      if (offeredPromptSuggestion !== null && text === " ") {
                        const end = offeredPromptSuggestion.length;
                        props.onChangeDraftMessage(offeredPromptSuggestion);
                        // UIKit places its caret after the typed space once this edit returns.
                        requestAnimationFrame(() =>
                          inputRef.current?.setSelection({ start: end, end }),
                        );
                        return;
                      }
                      props.onChangeDraftMessage(text);
                    }}
                    onSelectionChange={composerMenu.onSelectionChange}
                    onPasteImages={(uris) => {
                      if (isSubmissionLocked) return;
                      pendingNativeImagePasteCountRef.current += 1;
                      setPendingNativeImageCount((count) => count + uris.length);
                      void nativeImageSubmit.pasteImages(uris).finally(() => {
                        pendingNativeImagePasteCountRef.current -= 1;
                        setPendingNativeImageCount((count) => count - uris.length);
                      });
                    }}
                    onPasteImagesPending={(delta) =>
                      setPendingNativeImageCount((count) => count + delta)
                    }
                    onPasteText={(paste) => {
                      if (isSubmissionLocked) return;
                      const insertPaste = () => {
                        const insertion = replaceTextSelection({
                          value: paste.value,
                          selection: paste.selection,
                          text: paste.text,
                        });
                        const selection = { start: insertion.cursor, end: insertion.cursor };
                        props.onChangeDraftMessage(insertion.value);
                        composerMenu.onSelectionChange(selection);
                      };
                      const capabilities = props.serverConfig?.environment.capabilities;
                      const advertisedMax = capabilities?.fileAttachments?.maxUploadBytes;
                      const maxBytes =
                        advertisedMax === undefined
                          ? null
                          : clampFileAttachmentUploadBytes(advertisedMax);
                      const wouldExceedInputLimit =
                        paste.value.length -
                          Math.max(0, paste.selection.end - paste.selection.start) +
                          paste.text.length >
                        PROVIDER_SEND_TURN_MAX_INPUT_CHARS;
                      const canAttach =
                        maxBytes !== null &&
                        countComposerDraftAttachmentsAfterSelection(composerDraftKey, {
                          text: paste.value,
                          ...paste.selection,
                        }) < PROVIDER_SEND_TURN_MAX_ATTACHMENTS &&
                        new TextEncoder().encode(paste.text).byteLength <= maxBytes;
                      if (
                        pastedTextDisposition({
                          text: paste.text,
                          wouldExceedInputLimit,
                          canAttach: true,
                        }) === "attachment"
                      ) {
                        if (canAttach) {
                          pendingPastedTextAttachmentCountRef.current += 1;
                          setPendingPastedTextAttachmentCount(
                            pendingPastedTextAttachmentCountRef.current,
                          );
                          const finishAttachment = () => {
                            pendingPastedTextAttachmentCountRef.current = Math.max(
                              0,
                              pendingPastedTextAttachmentCountRef.current - 1,
                            );
                            setPendingPastedTextAttachmentCount(
                              pendingPastedTextAttachmentCountRef.current,
                            );
                          };
                          void props
                            .onNativePasteText(paste)
                            .then(finishAttachment, finishAttachment);
                        } else if (!wouldExceedInputLimit) {
                          insertPaste();
                        } else {
                          Dialog.alert(
                            gt`Pasted text is too large for this message`,
                            gt`Remove some text or an attachment, then paste again.`,
                          );
                        }
                        return;
                      }
                      insertPaste();
                    }}
                    placeholder={editorPlaceholder}
                    placeholderHint={editorPlaceholderHint}
                    onFocus={handleFocus}
                    onBlur={handleBlur}
                    onSubmit={(alternate) =>
                      void handleSend(
                        alternate && sendPresentation.alternate !== null
                          ? sendPresentation.alternate
                          : undefined,
                      )
                    }
                    submitTitle={sendPresentation.label}
                    alternateSubmitTitle={
                      sendPresentation.alternate === null
                        ? sendPresentation.label
                        : messages(FOLLOW_UP_ACTION_LABEL[sendPresentation.alternate])
                    }
                    {...compactEditor.editorProps}
                    textStyle={{
                      ...bodyText,
                      color: foregroundColor,
                    }}
                  />
                </View>
                {dictationCoversDraft ? (
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    pointerEvents="none"
                    className="absolute inset-x-0 flex-row items-center"
                    style={
                      compactEditor.isExpanded
                        ? {
                            top: compactEditor.editorProps.contentInsetVertical,
                            height: firstLineHeight,
                          }
                        : { top: 0, bottom: 0 }
                    }
                  >
                    <VoiceWaveform audioLevels={voiceInput.audioLevels} height={firstLineHeight} />
                  </View>
                ) : null}
              </Animated.View>
              {!showAttachmentStrip && stripAttachments.length > 0 ? (
                <View className="h-[44px] shrink-0 flex-row items-center gap-1 pl-1">
                  {stripAttachments.slice(0, compactAttachmentLimit).map((attachment) => (
                    <ComposerAttachmentThumbnail
                      environmentId={props.environmentId}
                      key={attachment.id}
                      attachment={attachment}
                      size={30}
                      borderRadius={8}
                      compact
                      onEditSketch={sketchEnabled ? sketch.edit : undefined}
                      onPressPreview={isSubmissionLocked ? undefined : onPressPreview}
                      onPressVideo={isSubmissionLocked ? undefined : onPressVideo}
                    />
                  ))}
                  {stripAttachments.length > compactAttachmentLimit ? (
                    <View className="size-[30px] items-center justify-center rounded-lg bg-subtle-strong">
                      <Text className="text-foreground-muted text-2xs font-t3-bold">
                        +{stripAttachments.length - compactAttachmentLimit}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              <View
                className="min-w-0 shrink flex-row items-center"
                style={
                  compactEditor.isExpanded ? { flex: 1, justifyContent: "flex-end" } : undefined
                }
              >
                <Animated.View
                  key={compactEditor.isExpanded ? "expanded" : "compact"}
                  className="min-w-0 shrink flex-row items-center"
                  entering={compactEditor.toolbarControlsEntering}
                >
                  {compactControl}
                  {modelControl}
                </Animated.View>
                <ComposerDictationButton
                  size={usesLargeControls ? "large" : "regular"}
                  state={voiceInput.state}
                  statusLabel={voicePresentation.statusLabel}
                  rawAudio={acceptsAudio && rawAudioEnabled === true}
                  isAvailable={voiceInput.isAvailable}
                  disabled={isSubmissionLocked}
                  onStart={startVoiceInput}
                  onStop={voiceInput.stop}
                  onCancel={voiceInput.cancel}
                />
                {showStopAction && !dictationOwnsSend ? (
                  <ComposerActionButton
                    size={usesLargeControls ? "large" : "regular"}
                    accessibilityLabel={gt`Stop agent`}
                    icon="stop.fill"
                    variant="danger"
                    disabled={!props.canOperateThread}
                    onPress={props.onStopThread}
                  />
                ) : showResumeAction && !dictationOwnsSend ? (
                  <ComposerActionButton
                    size={usesLargeControls ? "large" : "regular"}
                    accessibilityLabel={gt`Resume thread`}
                    icon="play"
                    disabled={!props.canOperateThread || resumingQueue}
                    onPress={() => void handleResumeQueue()}
                  />
                ) : (
                  <SendActionButton
                    size={usesLargeControls ? "large" : "regular"}
                    accessibilityLabel={sendBlockedReason ?? sendLabel}
                    presentation={sendPresentation}
                    disabled={!canTapSend}
                    onSend={isRecordingDictation ? handleDictationSend : handleSend}
                  />
                )}
              </View>
            </View>
          </View>
        </ThreadComposerSurface>

        {props.connectionState === "connected" && operateDenied ? (
          <Text className="pt-2 text-xs text-foreground-muted">
            <T>This connection cannot control this task. You can still edit your draft.</T>
          </Text>
        ) : null}
      </ComposerTriggerSurfaceLayout>

      <VideoPreviewModal source={previewVideo} onRequestClose={closePreview} />
      <FilePreviewModal source={previewFile} onRequestClose={closePreview} />
      {sketch.sheet}
    </>
  );
}
