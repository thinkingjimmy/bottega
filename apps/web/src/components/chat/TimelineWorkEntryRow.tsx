// bottega: Apply the product feature policy at this entry point.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
/**
 * [INPUT]: Timeline work entries, activity context, notice rows, tool details, and saved resources.
 * [OUTPUT]: Work entry rows, reasoning and question disclosures, linked thread labels, and resource cards.
 * [POS]: Renders individual activity steps inside the web and desktop chat timeline.
 * [PROTOCOL]: Update this header when making changes.
 */

// bottega: Database notices can open their table in Base.
import { BaseTableCard } from "../../bottega/base/BaseToolAction";
// bottega: Offer restoration on completed App publications.
import { AppPublishAction } from "../../bottega/apps/authoring/AppPublishAction";
// bottega: Designs have a saved card alongside the conversation's messages.
import { ArtifactCard } from "../../bottega/artifacts/ArtifactCard";
// bottega: Use one notice layout for statuses, sign-in, and diagnostics.
import { TimelineNoticeEntry } from "../../bottega/notices/timeline/TimelineNoticeEntry";
// bottega: Use the original choices in the question disclosure.
import { QuestionAnswerHistory } from "../../bottega/QuestionAnswerHistory";
import { isWorkLogNotice } from "@t3tools/client-runtime/work-log/notice";
import { TimelinePendingApprovalRow } from "./TimelinePendingApprovalRow";
import { workEntryIconName } from "@t3tools/client-runtime/work-log/entry-icon";
import { WorkLogDetails, WorkLogRow } from "./WorkLog";
import {
  getQuestionAnswerHistory,
  getQuestionTextPreview,
  userInputRequestQuestions,
} from "@t3tools/client-runtime/work-log/user-input";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadReference,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { splitThreadNames } from "@t3tools/client-runtime/thread-origin";
import { useSyncLayout } from "@legendapp/list/react";
import { Link } from "@tanstack/react-router";
import { notificationChildThreadId } from "@t3tools/client-runtime/state/thread-execution";
import {
  isStandaloneThoughtHeading,
  resolveViewedImageAsset,
  resolveWorkEntryToolPresentation,
  toolGroupAction,
  workEntryViewedImageDimensions,
  workEntryViewedImagePath,
} from "@t3tools/client-runtime/work-log/presentation";
import { t3ToolResultIndicatesFailure } from "@t3tools/client-runtime/t3ToolSummary";
import {
  threadActionReference,
  threadReadTarget,
  turnItemDetailRevision,
  turnItemNeedsDetailFetch,
} from "@t3tools/client-runtime/work-log/item-detail";
import { claudeSkillInvocation, commandNotificationLabel } from "@t3tools/shared/toolActivity";
import { msg, T, useGT, useMessages, Var, select, part } from "gt-react";
import { memo, use, useState } from "react";
import { observeResize } from "../../lib/observeResize";
import {
  workEntryDisplayIndicatesToolFailure,
  workEntrySignalsSevereFailure,
  workLogEntryIsToolLike,
} from "../../session-logic";
import ChatMarkdown from "../ChatMarkdown";
import { ChatMarkdownAssetImage } from "./ChatMarkdownMedia";
import type { ExpandedImagePreview } from "./ExpandedImagePreview";
import { findRevealRef } from "./markdownFindContext";
import { workGroupImageGallery } from "./markdownImageGallery";
import { useMcpServerIcon } from "./McpServerIconsContext";
import { McpSignInCard } from "./McpSignInCard";
import * as DateTime from "effect/DateTime";
import { XIcon } from "lucide-react";
import { SideThreadsOpenContext } from "../../hooks/useSideThreadTrigger";
import { useThreadTitle } from "../../state/threadTitles";
import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { environmentPresentations } from "../../state/presentation";
import { useLinkedEnvironments } from "../../state/peerLinks";
import { useTurnItemDetail } from "../../state/queries";
import { workEntryDisplayLabel, workEntryReadOutput } from "./MessagesTimeline.logic";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import type { MessageResolver } from "~/i18n/messages";
import { FetchedToolOutput, TurnItemDetailStatus, V2ItemInspector } from "./V2ItemInspector";
import { ThreadNameLink } from "./ThreadNameLink";
import { SubagentNotificationLink } from "./V2LifecycleRow";
import {
  TimelineRowCtx,
  TimelineRowActivityCtx,
  WorkGroupViewCtx,
  type TimelineRow,
  type TimelineWorkEntry,
} from "./timelineRowContext";
import { MESSAGE_HEADING_LEVEL, TimelineRowTimestamp } from "./TimelineRowParts";
import {
  failedToolIconClassName,
  toolIconAcceptsTint,
  ToolActivityIconView,
} from "./TimelineToolActivityIcon";
import {
  workToneIconClassName,
  workEntryRawCommand,
  buildToolCallExpandedBody,
  sliceThoughtPreviewSource,
  thoughtPreviewDirection,
  thoughtPreviewMarkdown,
} from "./TimelineWorkEntryRow.logic";
import { inspectorHasDetail, inspectorRepeatsLabel } from "./V2ItemInspector.logic";

const NO_TARGET_ENVIRONMENT = Atom.make(null);

export function useThreadReadTarget(
  entry: TimelineWorkEntry,
  sourceEnvironmentId: EnvironmentId,
  canNavigate: boolean,
) {
  const target = threadReadTarget(entry.structuredPayload, sourceEnvironmentId);
  const ref = target?.ref ?? null;
  const remote = ref !== null && ref.environmentId !== sourceEnvironmentId;
  const connectionPhase = useAtomValue(
    canNavigate && remote
      ? environmentPresentations.presentationAtom(ref.environmentId)
      : NO_TARGET_ENVIRONMENT,
    (environment) => environment?.connection.phase ?? null,
  );
  const connected = connectionPhase === "connected";
  const knownTitle = useThreadTitle(canNavigate ? ref : null, sourceEnvironmentId);
  if (target === null) return null;
  const { environmentId, threadId } = target.ref;
  const title = knownTitle || target.title;
  if (!title) return null;
  return {
    environmentId,
    threadId,
    sourceEnvironmentId,
    title,
    useLinkedRoute: remote && connectionPhase === null,
    checkLinkedRoute: remote && !connected,
  };
}

const THREAD_READ_STATUSES = ["inProgress", "completed", "failed", "declined", "stopped"] as const;
type ThreadReadStatus = (typeof THREAD_READ_STATUSES)[number];

// The label arrives resolved (or still English), so its status is found by resolving each one.
function threadReadStatus(
  label: string,
  entry: TimelineWorkEntry,
  resolve: MessageResolver,
): ThreadReadStatus | null {
  const payload = entry.structuredPayload;
  if (payload?.type !== "dynamic_tool") return null;
  if (t3ToolResultIndicatesFailure(payload.output)) return "failed";
  for (const resolver of [resolve, undefined]) {
    for (const status of THREAD_READ_STATUSES) {
      const presentation = resolveWorkEntryToolPresentation(
        { ...entry, toolLifecycleStatus: status },
        undefined,
        resolver,
      );
      if (presentation?.displayName === label) return status;
    }
  }
  return null;
}

export function threadReadLabel(
  label: string,
  entry: TimelineWorkEntry,
  target: ReturnType<typeof useThreadReadTarget>,
  resolve: MessageResolver,
) {
  const status = target && threadReadStatus(label, entry, resolve);
  if (!target || !status) return null;
  return {
    ...target,
    status,
    text: resolve(
      msg`${select({ status }, { inProgress: part`Reading thread “${{ title: target.title }}”`, completed: part`Read thread “${{ title: target.title }}”`, failed: part`Failed to read thread “${{ title: target.title }}”`, declined: part`Declined to read thread “${{ title: target.title }}”`, stopped: part`Stopped reading thread “${{ title: target.title }}”`, other: part`Reading thread “${{ title: target.title }}”` })}`,
    ),
  };
}

export function ThreadReadLabel({
  label,
  linked,
}: {
  label: NonNullable<ReturnType<typeof threadReadLabel>>;
  linked: boolean;
}) {
  const links = useLinkedEnvironments(
    linked && label.checkLinkedRoute ? label.sourceEnvironmentId : null,
    linked && label.checkLinkedRoute ? label.environmentId : undefined,
  );
  const dir = textDirection(label.title);
  const linkProps = {
    className:
      "min-w-0 truncate rounded-sm underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring",
    dir,
    children: label.title,
  };
  const title = !linked ? (
    // Not `truncate`: the live row's `background-clip: text` shine paints a right-to-left
    // scroll container's text at the wrong offset, so this clips without scrolling.
    <span className="min-w-0 overflow-clip text-ellipsis whitespace-nowrap" dir={dir}>
      {label.title}
    </span>
  ) : label.useLinkedRoute || links.has(label.environmentId) ? (
    <Link
      {...linkProps}
      to="/linked/$viaEnvironmentId/$linkedEnvironmentId/$linkedThreadId"
      params={{
        viaEnvironmentId: label.sourceEnvironmentId,
        linkedEnvironmentId: label.environmentId,
        linkedThreadId: label.threadId,
      }}
    />
  ) : (
    <Link
      {...linkProps}
      to="/$environmentId/$threadId"
      params={{ environmentId: label.environmentId, threadId: label.threadId }}
    />
  );
  return (
    <span className="flex min-w-0">
      {label.status === "completed" ? (
        <T>
          <span className="shrink-0">Read thread “</span>
          <Var>{title}</Var>
          <span className="shrink-0">”</span>
        </T>
      ) : label.status === "failed" ? (
        <T>
          <span className="shrink-0">Failed to read thread “</span>
          <Var>{title}</Var>
          <span className="shrink-0">”</span>
        </T>
      ) : label.status === "declined" ? (
        <T>
          <span className="shrink-0">Declined to read thread “</span>
          <Var>{title}</Var>
          <span className="shrink-0">”</span>
        </T>
      ) : label.status === "stopped" ? (
        <T>
          <span className="shrink-0">Stopped reading thread “</span>
          <Var>{title}</Var>
          <span className="shrink-0">”</span>
        </T>
      ) : (
        <T>
          <span className="shrink-0">Reading thread “</span>
          <Var>{title}</Var>
          <span className="shrink-0">”</span>
        </T>
      )}
    </span>
  );
}

const toolCallExpandedBodyClassName =
  "max-h-64 cursor-text overflow-auto whitespace-pre-wrap break-words font-mono text-foreground/80 text-(length:--font-size-code,var(--text-2xs)) leading-relaxed select-text";

function ReasoningTraceEntry({
  entry,
  isStreaming,
}: {
  readonly entry: TimelineWorkEntry;
  readonly isStreaming: boolean;
}) {
  const ctx = use(TimelineRowCtx);
  const projected = entry.projectedItem;
  const fetches =
    projected !== undefined &&
    projected.item.type === "reasoning" &&
    turnItemNeedsDetailFetch(projected.item);
  const detail = useTurnItemDetail(
    fetches && projected !== undefined
      ? {
          environmentId: ctx.activeThreadEnvironmentId,
          threadId: projected.sourceThreadId,
          itemId: projected.sourceItemId,
          revision: turnItemDetailRevision(projected.item),
        }
      : null,
    ctx.turnItemSource?.detail,
  );
  const fetchedItem = detail.data?.item;
  const fetchedReasoning = fetchedItem?.type === "reasoning" ? fetchedItem : null;
  const text = fetchedReasoning !== null ? fetchedReasoning.text : (entry.detail ?? "");
  const pending = fetches && fetchedReasoning === null && detail.isPending;
  const unavailable = fetches && fetchedReasoning === null && detail.data?.item === null;
  const error = fetches && fetchedReasoning === null && !unavailable ? detail.error : null;
  return (
    <>
      {text ? (
        <ChatMarkdown
          // bottega: Standalone thought headings use the same weight as the details.
          className={cn(
            "chat-markdown-thought",
            isStandaloneThoughtHeading(text) && "chat-markdown-thought-heading",
          )}
          text={text}
          cwd={ctx.markdownCwd}
          threadRef={ctx.threadRef ?? undefined}
          skills={ctx.skills}
          isStreaming={isStreaming}
          streamingId={entry.id}
          headingLevelOffset={MESSAGE_HEADING_LEVEL}
          onUseArtifactTemplate={ctx.onUseArtifactTemplate}
          onImageExpand={ctx.onImageExpand}
          lineBreaks
        />
      ) : null}
      {pending || error || unavailable ? (
        <TurnItemDetailStatus pending={pending} error={error} unavailable={unavailable} />
      ) : null}
    </>
  );
}

export function ReasoningTraceContent({ entries }: { entries: ReadonlyArray<TimelineWorkEntry> }) {
  const { isWorking, latestRunId } = use(TimelineRowActivityCtx);
  const isStreaming = (entry: TimelineWorkEntry) =>
    isWorking && entry.runId === latestRunId && entry.toolLifecycleStatus === "inProgress";
  return (
    <WorkLogDetails followLive={entries.some(isStreaming)}>
      {entries.map((entry) => (
        <ReasoningTraceEntry key={entry.id} entry={entry} isStreaming={isStreaming(entry)} />
      ))}
    </WorkLogDetails>
  );
}

type WorkEntryRowProps = {
  workEntry: TimelineWorkEntry;
  workspaceRoot: string | undefined;
  displayLabel?: string | undefined;
  groupAnchorKey?: string;
};

/** The threads a row names: what a notice is about, who answered, or what a tool call acted on. */
function rowRelatedThreads(
  item: OrchestrationV2TurnItem | undefined,
  environmentId: EnvironmentId,
): ReadonlyArray<OrchestrationV2ThreadReference> {
  if (item?.type === "notification") return item.threads ?? [];
  const reference =
    item?.type === "user_input_request"
      ? item.answeredBy
      : threadActionReference(item, environmentId);
  return reference ? [reference] : [];
}

export const SimpleWorkEntryRow = memo(function SimpleWorkEntryRow(props: WorkEntryRowProps) {
  const item = props.workEntry.projectedItem?.item;
  // bottega: An artifact card stays visible without expanding tool activity.
  if (item?.type === "system_notice" && item.openArtifactId !== undefined) {
    const ctx = use(TimelineRowCtx);
    return (
      <ArtifactCard
        threadRef={scopeThreadRef(ctx.activeThreadEnvironmentId, item.threadId)}
        item={item}
      />
    );
  }
  // bottega: A newly created Base table stays visible with the work log collapsed.
  if (item?.type === "system_notice" && item.baseTable !== undefined) {
    const ctx = use(TimelineRowCtx);
    return ctx.threadRef ? (
      <BaseTableCard table={item.baseTable} threadRef={ctx.threadRef} />
    ) : null;
  }
  const childThreadId =
    item?.type === "notification" ? notificationChildThreadId(item.source) : undefined;
  if (item?.type !== "notification" || childThreadId === undefined) {
    return <WorkEntryLogRow {...props} />;
  }
  const ctx = use(TimelineRowCtx);
  return (
    <SubagentNotificationLink
      parentRef={scopeThreadRef(ctx.activeThreadEnvironmentId, item.threadId)}
      childThreadId={childThreadId}
      taskIds={item.source.kind === "delegated_task" ? item.source.taskIds : undefined}
      outcome={item.outcome}
      createdAt={props.workEntry.createdAt}
      timestampFormat={ctx.timestampFormat}
      onOpenThread={ctx.onOpenThread}
      fallback={<WorkEntryLogRow {...props} />}
    />
  );
});

export function ViewedImagesTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "viewed-images" }>;
}) {
  const { threadRef, workspaceRoot, onImageExpand } = use(TimelineRowCtx);
  if (!threadRef) return null;
  return (
    <div className="flex flex-wrap items-start gap-2 px-0.5" data-image-gallery>
      {row.images.map(({ path, pending, dimensions }) => {
        const image = resolveViewedImageAsset(path, {
          threadId: threadRef.threadId,
          workspaceRoot,
        });
        return image ? (
          <ChatMarkdownAssetImage
            key={path}
            environmentId={threadRef.environmentId}
            resource={image.resource}
            pending={pending}
            alt={image.alt}
            srcFragment={image.srcFragment}
            knownSize={dimensions}
            workspaceRoot={workspaceRoot}
            maxHeightRem={10}
            onImageExpand={onImageExpand}
          />
        ) : null;
      })}
    </div>
  );
}

function WorkEntryLogRow(props: WorkEntryRowProps) {
  const { workEntry, workspaceRoot, displayLabel, groupAnchorKey } = props;
  const ctx = use(TimelineRowCtx);
  const serverIcon = useMcpServerIcon(workEntry.toolSource?.key);
  const gt = useGT();
  const m = useMessages();
  const { threadRef, onImageExpand, timestampFormat } = ctx;
  const threadTarget = useThreadReadTarget(
    workEntry,
    ctx.activeThreadEnvironmentId,
    ctx.threadRef !== null,
  );
  const createdThread =
    workEntry.projectedItem?.item.type === "thread_created"
      ? workEntry.projectedItem.item
      : undefined;
  // bottega: Keep one-click thread origin links hidden pending product review.
  const canOpenThreads = !isHidden("thread-origin-links") && use(SideThreadsOpenContext);
  const relatedThreads = canOpenThreads
    ? rowRelatedThreads(workEntry.projectedItem?.item, ctx.activeThreadEnvironmentId)
    : [];
  const groupView = use(WorkGroupViewCtx);
  const expandedEntries =
    groupView?.state.expandedEntries ?? ctx.workGroupViewState.expandedEntries;
  const [expanded, setExpanded] = useState(() => expandedEntries.has(workEntry.id));
  const syncLayout = useSyncLayout();
  const [labelCutOff, setLabelCutOff] = useState(false);
  const toggleExpanded = () => {
    const next = !expanded;
    if (groupView) groupView.onToggleEntry();
    else if (groupAnchorKey !== undefined) ctx.onToggleWorkEntry(groupAnchorKey);
    if (next) expandedEntries.add(workEntry.id);
    else expandedEntries.delete(workEntry.id);
    if (!next && workEntry.projectedItem?.item.type === "file_change") setLabelCutOff(false);
    setExpanded(next);
    syncLayout();
  };
  const projected = workEntry.projectedItem;
  const item = projected?.item;
  // bottega: Give the step a stable title and keep its content as a secondary preview.
  const isReasoning = workEntry.itemType === "reasoning";
  const reasoningLabel = isReasoning
    ? workEntry.toolLifecycleStatus === "inProgress"
      ? gt`Thinking`
      : gt`Thought`
    : null;
  const questionHeading = workEntry.questionAnswer
    ? getQuestionTextPreview(workEntry.questionAnswer)
    : "";
  const previewText =
    (expanded ? reasoningLabel : null) ??
    (questionHeading || (displayLabel ?? workEntryDisplayLabel(workEntry, workspaceRoot, m)));
  const thoughtPreview =
    reasoningLabel && !expanded && workEntry.detail?.trim()
      ? sliceThoughtPreviewSource(workEntry.detail)
      : null;
  const labelOnly = item !== undefined && inspectorRepeatsLabel(item, previewText);
  // An opened edit row wraps a cut-off file name, since its panel no longer repeats the path.
  const opensFileName = expanded && item?.type === "file_change";
  // bottega: Adding the disclosure button replaces the label node, so its observer follows the ref.
  const labelRef = (label: HTMLSpanElement | null) => {
    const measures = labelOnly ? !expanded : opensFileName && !labelCutOff;
    if (!label || !measures || !previewText) return;
    const measure = () => setLabelCutOff(label.scrollWidth > label.clientWidth);
    measure();
    return observeResize(label, measure);
  };
  const labelUncut = expanded && (labelOnly || (opensFileName && labelCutOff));
  // Only a notice's summary names its threads; a question can repeat a thread's title by chance.
  const threadNames =
    item?.type === "notification"
      ? splitThreadNames(previewText, relatedThreads)
      : { parts: [previewText], unnamed: relatedThreads };
  // Every name in the label is a link, so none may be cut off.
  const wrapLabel = labelUncut || threadNames.parts.length > 1;
  const selectableLabel = labelUncut || opensFileName;
  const commandNotice =
    !wrapLabel && item?.type === "notification" && item.summary === previewText
      ? commandNotificationLabel(item)
      : undefined;
  const notice = workEntry.structuredPayload;
  // bottega: Keep the MCP sign-in card behind the mcp-gateway feature gate.
  // The sign-in that finishes a server an agent added for the user; other notices stay rows.
  if (
    !isHidden("mcp-gateway") &&
    notice?.type === "system_notice" &&
    notice.mcpSignIn?.requested === true &&
    notice.providerThreadId !== null
  ) {
    return (
      <McpSignInCard
        environmentId={ctx.activeThreadEnvironmentId}
        threadId={notice.threadId}
        providerThreadId={notice.providerThreadId}
        server={notice.mcpSignIn.server}
        noticeAt={DateTime.toEpochMillis(notice.updatedAt)}
      />
    );
  }
  // bottega: Keep each tagged notice at its existing position in the work log.
  if (projected && isWorkLogNotice(projected.item)) {
    return (
      <TimelineNoticeEntry
        item={projected.item}
        visibility={projected.visibility}
        createdAt={workEntry.createdAt}
        expanded={expanded}
        onToggle={toggleExpanded}
      />
    );
  }
  const pendingApproval =
    projected?.item.type === "approval_request"
      ? ctx.pendingApprovals.get(projected.item.requestId)
      : undefined;
  if (pendingApproval) return <TimelinePendingApprovalRow approval={pendingApproval} />;
  const toneIconClassName = workToneIconClassName(workEntry.tone);
  const showWarningIndicator = workEntry.sourceActivityKind === "runtime.warning";
  const showFailedIndicator =
    !showWarningIndicator && workEntryDisplayIndicatesToolFailure(workEntry);
  const showDestructiveRowStyle =
    !showWarningIndicator &&
    showFailedIndicator &&
    (workEntrySignalsSevereFailure(workEntry) || !workLogEntryIsToolLike(workEntry));
  const entryIconName =
    showWarningIndicator || showDestructiveRowStyle ? "circle-alert" : workEntryIconName(workEntry);
  const entryToolIcon =
    showWarningIndicator || showDestructiveRowStyle
      ? undefined
      : (workEntry.toolIcon ?? workEntry.toolSource?.icon ?? serverIcon);
  const answerPreview = workEntry.questionAnswer
    ? getQuestionAnswerHistory(
        workEntry.questionAnswer,
        userInputRequestQuestions(workEntry.structuredPayload),
        m,
      ).preview
    : null;
  const viewedImagePath = workEntryViewedImagePath(workEntry);
  const payload = workEntry.structuredPayload;
  const skill =
    payload?.type === "dynamic_tool"
      ? claudeSkillInvocation(payload.toolName, payload.input)
      : undefined;
  const fileRead = toolGroupAction(workEntry) === "read";
  const plainOutput = fileRead
    ? workEntryReadOutput(workEntry, workspaceRoot)
    : skill
      ? (skill.args ?? null)
      : undefined;
  const viewedImage =
    viewedImagePath && threadRef
      ? resolveViewedImageAsset(viewedImagePath, {
          threadId: threadRef.threadId,
          workspaceRoot,
        })
      : null;
  const groupViewedImages = groupView?.viewedImages;
  // Images in this entry's expanded body page through the group's viewed images, like its strip.
  const expandImage =
    viewedImage && groupViewedImages
      ? (preview: ExpandedImagePreview) =>
          onImageExpand(workGroupImageGallery(groupViewedImages, viewedImagePath, preview))
      : onImageExpand;
  const canExpand =
    previewText.trim().length > 0 ||
    (workEntry.itemType === "dynamic_tool" && workEntry.toolData !== undefined) ||
    Boolean(
      workEntryRawCommand(workEntry) ||
      workEntry.command?.trim() ||
      workEntry.detail?.trim() ||
      workEntry.changedFiles?.length ||
      viewedImage,
    );
  const expandedBody =
    expanded && !isReasoning && (plainOutput !== undefined || item === undefined)
      ? plainOutput !== undefined
        ? plainOutput
        : buildToolCallExpandedBody(
            workEntry,
            workspaceRoot,
            previewText,
            viewedImage ? viewedImagePath : null,
            m,
          )
      : null;
  const plainBody = expandedBody ? (
    <pre className={toolCallExpandedBodyClassName}>{expandedBody}</pre>
  ) : null;
  const showsPlainToolOutput =
    plainOutput !== undefined &&
    item !== undefined &&
    (turnItemNeedsDetailFetch(item) ||
      (fileRead && item.type === "dynamic_tool" && item.output != null));
  const canExpandProjectedItem = labelOnly
    ? expanded || labelCutOff
    : plainOutput !== undefined
      ? Boolean(plainOutput || viewedImage || workEntry.questionAnswer || showsPlainToolOutput)
      : item === undefined
        ? canExpand
        : isReasoning
          ? Boolean(
              workEntry.detail?.trim() || (item.type === "reasoning" && item.textOmitted === true),
            )
          : Boolean(viewedImage || workEntry.questionAnswer || inspectorHasDetail(item));
  const iconWrapperClass = cn(
    "flex size-4 items-center justify-center",
    showWarningIndicator
      ? "text-warning"
      : showDestructiveRowStyle
        ? "text-destructive"
        : showFailedIndicator
          ? failedToolIconClassName
          : workEntry.tone === "tool"
            ? "text-icon-muted"
            : toneIconClassName,
  );
  const headingClass = showWarningIndicator
    ? "font-medium text-warning-foreground"
    : showDestructiveRowStyle
      ? "font-medium text-destructive-foreground"
      : workEntry.itemType === "command_execution"
        ? "font-mono text-xs"
        : undefined;
  const threadLabel = isReasoning ? null : threadReadLabel(previewText, workEntry, threadTarget, m);
  const accessiblePreview = [
    reasoningLabel !== previewText ? reasoningLabel : null,
    threadLabel?.text ?? previewText,
    answerPreview,
  ]
    .filter(Boolean)
    .join(": ");
  const accessibleDisplayText = showFailedIndicator
    ? gt`${{ label: accessiblePreview }}, tool call failed`
    : accessiblePreview;
  const threadLink = (reference: OrchestrationV2ThreadReference) => (
    <ThreadNameLink
      key={`${reference.environmentId ?? ""}:${reference.threadId}`}
      environmentId={ctx.activeThreadEnvironmentId}
      reference={reference}
      onOpenThread={ctx.onOpenThread}
    />
  );
  return (
    <WorkLogRow
      data-work-entry-id={workEntry.id}
      data-v2-item-type={workEntry.projectedItem?.item.type}
      data-v2-item-visibility={workEntry.projectedItem?.visibility}
      disclosure={
        canExpandProjectedItem
          ? {
              expanded,
              accessibleLabel: accessibleDisplayText,
              linkedLabel: threadLabel !== null,
              onToggle: toggleExpanded,
            }
          : undefined
      }
      wrapLabel={wrapLabel}
      icon={
        <span
          className={iconWrapperClass}
          role={showFailedIndicator ? "img" : undefined}
          aria-label={showFailedIndicator ? gt`Tool call failed` : undefined}
        >
          <ToolActivityIconView
            icon={entryToolIcon}
            fallbackName={entryIconName}
            className="block size-4 shrink-0 stroke-2"
            muted
          />
        </span>
      }
      label={
        <span className="flex min-w-0 items-baseline gap-1.5">
          {reasoningLabel ? (
            <>
              <span className="shrink-0">{reasoningLabel}</span>
              {thoughtPreview !== null ? (
                <span
                  className="min-w-0 truncate text-secondary-label"
                  dir={thoughtPreviewDirection(thoughtPreview)}
                >
                  <ChatMarkdown
                    inline
                    text={thoughtPreview}
                    cwd={ctx.markdownCwd}
                    parseRawHtml={false}
                    extensions={thoughtPreviewMarkdown(reasoningLabel)}
                  />
                </span>
              ) : null}
            </>
          ) : (
            <span
              ref={commandNotice ? undefined : labelRef}
              onClick={
                selectableLabel
                  ? (event) => {
                      const selection =
                        event.currentTarget.ownerDocument.defaultView?.getSelection();
                      if (
                        selection &&
                        !selection.isCollapsed &&
                        event.currentTarget.contains(selection.anchorNode) &&
                        selection.containsNode(event.target as Node, true)
                      ) {
                        event.stopPropagation();
                      }
                    }
                  : undefined
              }
              className={cn(
                answerPreview ? "min-w-0" : "min-w-0 flex-1",
                wrapLabel
                  ? "whitespace-pre-wrap wrap-anywhere"
                  : commandNotice
                    ? "flex"
                    : "truncate",
                selectableLabel && "select-text!",
                headingClass,
              )}
            >
              {commandNotice ? (
                <>
                  <span ref={labelRef} className="truncate">
                    {commandNotice.label}
                  </span>
                  <span className="shrink-0">{commandNotice.suffix}</span>
                </>
              ) : threadLabel ? (
                <ThreadReadLabel label={threadLabel} linked={ctx.threadRef !== null} />
              ) : (
                threadNames.parts.map((part) =>
                  typeof part === "string" ? part : threadLink(part),
                )
              )}
            </span>
          )}
          {answerPreview ? (
            <span
              dir="auto"
              className={cn(
                "min-w-0 truncate",
                expanded ? "text-muted-foreground" : "text-foreground",
              )}
            >
              {answerPreview}
            </span>
          ) : null}
        </span>
      }
      beside={
        threadNames.unnamed.length === 0
          ? undefined
          : threadNames.unnamed.map((reference) => (
              <span
                key={`${reference.environmentId ?? ""}:${reference.threadId}`}
                className="flex max-w-full min-w-0"
              >
                {item?.type === "user_input_request" ? (
                  <span className="flex min-w-0 gap-1 text-muted-foreground">
                    <T context="the thread's name follows">
                      <span className="shrink-0">answered by</span>{" "}
                      <Var>{threadLink(reference)}</Var>
                    </T>
                  </span>
                ) : (
                  threadLink(reference)
                )}
              </span>
            ))
      }
      actions={
        <>
          {/* bottega: App versions are restored directly from the App tool result. */}
          <AppPublishAction projectedItem={workEntry.projectedItem} threadRef={threadRef} />
          {createdThread ? (
            <button
              type="button"
              className="shrink-0 rounded-sm text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              aria-label={
                createdThread.title != null
                  ? gt`Open ${{ title: createdThread.title }}`
                  : gt`Open created thread`
              }
              onClick={() => ctx.onOpenThread(createdThread.targetThreadId)}
            >
              <T>Open chat</T>
            </button>
          ) : null}
        </>
      }
      trailing={
        showFailedIndicator && !showDestructiveRowStyle && !toolIconAcceptsTint(entryToolIcon) ? (
          <XIcon aria-hidden className={cn("size-3 shrink-0", failedToolIconClassName)} />
        ) : null
      }
      // bottega: Keep the time at the end of the row, after any tool actions.
      timestamp={
        <TimelineRowTimestamp createdAt={workEntry.createdAt} timestampFormat={timestampFormat} />
      }
    >
      {expanded && viewedImage && threadRef ? (
        <WorkLogDetails kind="media">
          <ChatMarkdownAssetImage
            environmentId={threadRef.environmentId}
            resource={viewedImage.resource}
            alt={viewedImage.alt}
            srcFragment={viewedImage.srcFragment}
            knownSize={workEntryViewedImageDimensions(workEntry)}
            workspaceRoot={workspaceRoot}
            maxHeightRem={16}
            onImageExpand={expandImage}
          />
        </WorkLogDetails>
      ) : null}
      {/* bottega: The turn item carries the choices offered with the saved question. */}
      {(expanded || ctx.findActive) && workEntry.questionAnswer ? (
        <QuestionAnswerHistory
          environmentId={ctx.activeThreadEnvironmentId}
          answer={workEntry.questionAnswer}
          questions={
            projected?.item.type === "user_input_request" ? projected.item.questions : undefined
          }
          hidden={!expanded}
          revealRef={findRevealRef(() => {
            if (!expanded) toggleExpanded();
          })}
        />
      ) : null}
      {expanded && isReasoning ? <ReasoningTraceContent entries={[workEntry]} /> : null}
      {expanded &&
      !isReasoning &&
      !labelOnly &&
      !workEntry.questionAnswer &&
      canExpandProjectedItem &&
      (expandedBody ||
        showsPlainToolOutput ||
        (workEntry.projectedItem && plainOutput === undefined)) ? (
        // bottega: ShellCommandBlock renders its own bordered card, so command rows skip the outer panel border.
        <WorkLogDetails
          kind={
            item?.type === "command_execution" &&
            workEntry.projectedItem &&
            plainOutput === undefined
              ? "media"
              : item?.type === "file_change"
                ? "compact-panel"
                : "panel"
          }
        >
          {workEntry.projectedItem && plainOutput === undefined ? (
            <V2ItemInspector
              projectedItem={workEntry.projectedItem}
              environmentId={ctx.activeThreadEnvironmentId}
              cwd={ctx.markdownCwd}
              workspaceRoot={workspaceRoot}
              onOpenToolDiff={ctx.onOpenToolDiff}
              onImageExpand={expandImage}
              source={ctx.turnItemSource}
              rowLabel={previewText}
            />
          ) : showsPlainToolOutput && workEntry.projectedItem ? (
            <FetchedToolOutput
              projectedItem={workEntry.projectedItem}
              environmentId={ctx.activeThreadEnvironmentId}
              fileRead={fileRead}
              cwd={ctx.markdownCwd ?? workspaceRoot}
              workspaceRoot={workspaceRoot}
              fallbackBody={plainBody}
              onImageExpand={expandImage}
              source={ctx.turnItemSource}
              showsViewedImage={Boolean(viewedImage)}
            />
          ) : (
            plainBody
          )}
        </WorkLogDetails>
      ) : null}
    </WorkLogRow>
  );
}
