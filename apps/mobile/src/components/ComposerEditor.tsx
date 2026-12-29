import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { providerSkillHasFile } from "@t3tools/client-runtime/providerSkills";
import {
  pastedSecretReferenceFiles,
  secretRequestPrivacyNote,
} from "@t3tools/client-runtime/secret-request";
import * as Dialog from "./ui/Dialog";
import { ComposerContextId } from "@t3tools/contracts/composerContext";
import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useMessages, T, useGT, plural, part } from "gt-react-native";
import { useEffect, useState } from "react";
// bottega: Include ProjectId for Design ./DESIGN.md probing.
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { encodeComposerContextFragment } from "@t3tools/shared/composerContextClipboard";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { resolveComposerChipRange } from "@t3tools/shared/composerInlineTokens";
import {
  collectAssistantCitations,
  serializeAssistantCitation,
  withAssistantCitationComment,
} from "@t3tools/shared/assistantCitations";
import { AssistantCitationSheet } from "./AssistantCitationSheet";
import { ComposerEditor as NativeComposerEditor } from "../native/T3ComposerEditor";
import type { ComposerEditorProps as NativeComposerEditorProps } from "../native/T3ComposerEditor";
import {
  appendComposerDraftAttachments,
  composerContextImportsAtom,
  createComposerDraftContextHistory,
  cutComposerDraftImageIds,
  getComposerDraftAfterSelection,
  getComposerDraftSnapshot,
  insertComposerDraftContext,
  insertComposerDraftText,
  rememberComposerDraftSelection,
  setComposerDraftContext,
  setComposerContextImporting,
  useComposerDraft,
  useComposerDraftResetGeneration,
} from "../state/use-composer-drafts";
import { importComposerContextClipboard } from "../lib/composerContextClipboard";
import { startComposerDraftOperation } from "../state/composerDraftOperations";
import { appAtomRegistry } from "../state/atom-registry";
import { queuedEditAttachmentIds } from "../state/queued-run-edit";
import { enrichedModelDetails, enrichedModelReference } from "../lib/enrichedLinkPresentation";
import { useModelMentions } from "../state/model-mentions";
import { mobilePreferencesAtom } from "../state/preferences";
import { useOpenThreadLink } from "../features/threads/useOpenThreadLink";
import { useLinkedEnvironments } from "../state/peerLinks";
// bottega: Base references resolve on their original host and have no inline context record.
import { BaseDraftSheet } from "../features/apps/baseAccess/BaseDraftSheet";
import { ComposerContextSheet } from "./ComposerContextSheet";
// bottega: Open native Design mode/style Bottom Sheet when tapping an editable Design chip.
import {
  isDesignOptionsSkillRecord,
  updateComposerDesignOptions,
} from "../features/apps/composerSkills";
import { DesignOptionsSheet } from "../features/apps/composer/DesignOptionsSheet";
import { threadIdFromMobileDraftKey } from "../features/apps/composer/designSkill.logic";
import { useMobileProjectDesignFile } from "../features/apps/composer/useMobileProjectDesignFile";
import { AppText as Text } from "./ui/AppText";
import {
  assistantCitationDraftWithinLimit,
  composerDocumentAttachment,
  composerMentionPath,
  type ComposerDocumentAttachment,
} from "../lib/composerContext";

export type ComposerEditorProps = NativeComposerEditorProps & {
  readonly acceptPendingContextPaste?: boolean;
  readonly onContextPasteStart?: () => (success: boolean) => void;
  readonly draftKey?: string | null;
  readonly hidden?: boolean;
  readonly environmentId?: EnvironmentId;
  // bottega: Active project and worktree for probing ./DESIGN.md when the Design chip is active.
  readonly projectId?: ProjectId;
  readonly worktreePath?: string | null;
  readonly onOpenMention?: (path: string) => void;
  readonly onOpenAttachment?: (attachment: ComposerDocumentAttachment) => void;
  readonly chipsInert?: boolean;
  readonly onInertChipPress?: () => void;
};

export function ComposerEditor({
  acceptPendingContextPaste,
  onContextPasteStart,
  draftKey,
  hidden,
  environmentId,
  // bottega: Pass active project/worktree for Design ./DESIGN.md probe.
  projectId,
  worktreePath,
  onOpenMention,
  onOpenAttachment,
  chipsInert,
  onInertChipPress,
  ...props
}: ComposerEditorProps) {
  const m = useMessages();
  const gt = useGT();
  const draft = useComposerDraft(draftKey ?? null);
  const readResetGeneration = useComposerDraftResetGeneration(draftKey ?? null);
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const preferredEnterBehavior = AsyncResult.isSuccess(preferencesResult)
    ? preferencesResult.value.composerEnterBehavior
    : undefined;
  const contextHistory = createComposerDraftContextHistory();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the attachment file leases held for native text undo when the history is replaced or unmounts
  useEffect(() => () => contextHistory.dispose(), [contextHistory]);
  const changeText = (text: string) => {
    const restored = contextHistory.restore(
      text,
      draftKey ? getComposerDraftSnapshot(draftKey) : draft,
    );
    props.onChangeText(text);
    if (draftKey) {
      setComposerDraftContext(draftKey, restored.context);
      appendComposerDraftAttachments(draftKey, restored.attachments, { restore: true });
    }
  };
  const [opened, setOpened] = useState<{
    source: string;
    start: number;
    end: number;
    original: string;
    generation: number;
  } | null>(null);
  const selected = opened && opened.generation === readResetGeneration() ? opened : null;
  const linkedEnvironments = useLinkedEnvironments(environmentId ?? null);
  const resolvedEnvironmentId = environmentId ?? draft.project?.environmentId;
  const resolvedProjectId = projectId ?? draft.project?.projectId;
  const resolvedWorktreePath = worktreePath ?? draft.workspaceSelection?.worktreePath ?? null;
  // bottega: Derive current conversation threadId so pasted Design artifact targets stay scoped to their source thread.
  const draftThreadId = threadIdFromMobileDraftKey(draftKey, environmentId);
  // bottega: Probe ./DESIGN.md on demand when the draft contains a Design skill chip.
  const hasDesignSkill = draft.context?.records.some(isDesignOptionsSkillRecord) ?? false;
  const hasProjectDesignFile = useMobileProjectDesignFile(
    resolvedEnvironmentId,
    resolvedProjectId,
    resolvedWorktreePath,
    hasDesignSkill,
  );
  const models = useModelMentions(resolvedEnvironmentId, props.value);
  const contextImports = useAtomValue(composerContextImportsAtom);
  const importing = draftKey ? contextImports[draftKey] === true : false;
  const pasteContext = async (
    clipboard: Parameters<NonNullable<NativeComposerEditorProps["onPasteContext"]>>[0],
  ) => {
    if (
      !draftKey ||
      appAtomRegistry.get(composerContextImportsAtom)[draftKey] ||
      (props.readOnly && !acceptPendingContextPaste) ||
      props.editable === false
    )
      return;
    const insertion = { text: clipboard.value, ...clipboard.selection };
    const operation = startComposerDraftOperation(draftKey);
    const { signal } = operation;
    const finishPaste = onContextPasteStart?.();
    setComposerContextImporting(draftKey, true);
    const settled = await settlePromise(async () => {
      const retained = getComposerDraftAfterSelection(draftKey, insertion);
      const cutImageIds = cutComposerDraftImageIds(retained, environmentId);
      const result = await importComposerContextClipboard(
        clipboard,
        retained.attachments.length,
        signal,
        retained.context?.records.length ?? 0,
        environmentId,
        linkedEnvironments,
        new Set([...queuedEditAttachmentIds(draftKey), ...cutImageIds.keys()]),
        // bottega: Scope copied Design artifactId targets to the destination thread.
        draftThreadId,
      );
      if (signal.aborted) return false;
      if (!result) {
        insertComposerDraftText(draftKey, clipboard.text, insertion);
        return true;
      }
      const records = result.context.records.map((record) => {
        const reused = "attachmentId" in record ? cutImageIds.get(record.attachmentId) : undefined;
        return reused ? { ...record, attachmentId: reused } : record;
      });
      if (
        !insertComposerDraftContext(
          draftKey,
          { ...result, context: { ...result.context, records } },
          insertion,
          operation.addition,
        )
      ) {
        Dialog.alert(
          gt`Could not paste context`,
          gt`Remove some attachments or context items from the draft, then paste again.`,
        );
        return false;
      }
      const warnings: string[] = [];
      if (result.failures.length > 0)
        warnings.push(
          gt`Some attachments could not be copied. Reconnect to the source environment and copy them again.`,
        );
      if (result.skippedThreads.length > 0)
        warnings.push(
          gt`${plural(
            { count: result.skippedThreads.length },
            {
              one: part`${{ titles: result.skippedThreads.map((title) => `"${title}"`).join(", ") }} is on another machine.`,
              other: part`${{ titles: result.skippedThreads.map((title) => `"${title}"`).join(", ") }} are on another machine.`,
            },
          )}`,
        );
      if (warnings.length > 0)
        Dialog.alert(
          gt`Some context is unavailable`,
          [...warnings, gt`Those references are marked unavailable.`].join("\n\n"),
        );
      return warnings.length === 0;
    });
    operation.finish();
    setComposerContextImporting(draftKey, false);
    finishPaste?.(!signal.aborted && AsyncResult.isSuccess(settled) && settled.value);
    if (AsyncResult.isFailure(settled) && !signal.aborted) {
      const error = squashAtomCommandFailure(settled);
      Dialog.alert(
        gt`Could not paste context`,
        error instanceof Error
          ? (errorDisplayMessage(error, m) ?? error.message)
          : gt`Try copying again.`,
      );
    }
  };
  const clipboardFragment =
    environmentId && draft.context
      ? encodeComposerContextFragment({
          version: 1,
          // bottega: Include source threadId so same-conversation Design artifactId targets remain scoped on paste.
          source: { environmentId, ...(draftThreadId ? { threadId: draftThreadId } : {}) },
          records: draft.context.records.map((record) => {
            if (!("attachmentId" in record)) return record;
            const attachment = draft.attachments.find((entry) => entry.id === record.attachmentId);
            return {
              ...record,
              attachmentId:
                attachment?.uploadEnvironmentId === environmentId
                  ? (attachment.uploadedAttachmentId ?? record.attachmentId)
                  : record.attachmentId,
            };
          }),
        })
      : "";
  const openThreadLink = useOpenThreadLink(environmentId ?? null);
  const selectedReference = selected
    ? collectComposerContextReferences(selected.source)[0]
    : undefined;
  const selectedCitation = selected
    ? collectAssistantCitations(selected.source)[0]?.citation
    : undefined;
  const selectedSkillName = selected?.source.match(/^\p{Sc}(.+)$/u)?.[1];
  const selectedSkill = selectedSkillName
    ? props.skills?.find((skill) => skill.name === selectedSkillName)
    : undefined;
  const selectedSkillPath =
    selectedSkill?.path && providerSkillHasFile({ path: selectedSkill.path })
      ? selectedSkill.path
      : undefined;
  const record = draft.context?.records.find(
    (entry) => entry.contextId === selectedReference?.contextId,
  );
  // bottega: Editable Design skill chips open the mode & style Bottom Sheet instead of the generic context sheet.
  const selectedDesignSkill =
    selected &&
    draftKey &&
    !props.readOnly &&
    props.editable !== false &&
    isDesignOptionsSkillRecord(record)
      ? record
      : undefined;
  const liveRange = () => {
    if (!selected || selected.generation !== readResetGeneration()) return null;
    const current = draftKey ? getComposerDraftSnapshot(draftKey).text : props.value;
    return resolveComposerChipRange(selected.original, current, selected);
  };
  const removeSelected =
    props.readOnly || props.editable === false
      ? undefined
      : () => {
          const range = liveRange();
          if (range) {
            changeText(range.current.slice(0, range.start) + range.current.slice(range.end));
            props.onSelectionChange?.({ start: range.start, end: range.start });
          }
          setOpened(null);
        };
  const draftWithComment = (comment: string) => {
    const range = liveRange();
    if (!range || !selectedCitation) return null;
    const next = serializeAssistantCitation(
      withAssistantCitationComment(selectedCitation, comment),
    );
    const hasTrailingSpace = range.current[range.end] === " ";
    return {
      text: range.current.slice(0, range.start) + next + range.current.slice(range.end),
      cursor: range.start + next.length + (hasTrailingSpace ? 1 : 0),
    };
  };
  const commentSelectedCitation =
    props.readOnly || props.editable === false || !selectedCitation
      ? undefined
      : (comment: string) => {
          const updated = draftWithComment(comment);
          if (!updated) return;
          const { text, cursor } = updated;
          if (!assistantCitationDraftWithinLimit(text)) {
            Dialog.alert(
              gt`Could not update quote`,
              gt`This comment would make the message too long to send. Shorten the comment or draft.`,
            );
            return;
          }
          if (draftKey)
            rememberComposerDraftSelection(draftKey, text, { start: cursor, end: cursor });
          changeText(text);
        };
  return (
    <>
      {/* Reset revision history with the recreated iOS view without aborting context imports. */}
      <NativeComposerEditor
        key={hidden ? "hidden" : "visible"}
        {...props}
        models={models}
        enterBehavior={props.enterBehavior ?? preferredEnterBehavior}
        onChangeText={changeText}
        readResetGeneration={readResetGeneration}
        readOnly={props.readOnly || importing}
        onSubmit={importing ? undefined : props.onSubmit}
        clipboardFragment={clipboardFragment ?? undefined}
        onPasteContext={(clipboard) => void pasteContext(clipboard)}
        context={draft.context}
        // bottega: Pass live ./DESIGN.md state so the inline Design chip reflects custom overrides.
        hasProjectDesignFile={hasDesignSkill ? hasProjectDesignFile : undefined}
        onContextPress={(selection) => {
          // bottega: A Base reference can show its scope before the composer expands.
          if (collectComposerContextReferences(selection.source)[0]?.kind === "base-selection") {
            setOpened({ ...selection, original: props.value, generation: readResetGeneration() });
            return;
          }
          if (chipsInert) {
            onInertChipPress?.();
            return;
          }
          const path = composerMentionPath(selection.source, draft.context);
          if (path && onOpenMention) {
            onOpenMention(path);
            return;
          }
          const [secret] = pastedSecretReferenceFiles(selection.source);
          if (secret) {
            Dialog.alert(secret.name, secretRequestPrivacyNote({ delivery: "file" }, m));
            return;
          }
          const model = enrichedModelReference(selection.source, models);
          if (model) {
            Dialog.alert(model.label, enrichedModelDetails(model));
            return;
          }
          const document = composerDocumentAttachment(selection.source, draft.context);
          if (document && onOpenAttachment) {
            onOpenAttachment(document);
            return;
          }
          setOpened({ ...selection, original: props.value, generation: readResetGeneration() });
        }}
        onSelectionChange={(selection) => {
          if (draftKey)
            rememberComposerDraftSelection(
              draftKey,
              getComposerDraftSnapshot(draftKey).text,
              selection,
            );
          props.onSelectionChange?.(selection);
        }}
      />
      {importing ? (
        <Text className="py-2 text-xs text-foreground-muted">
          <T>Copying context…</T>
        </Text>
      ) : null}
      {selectedCitation ? (
        <AssistantCitationSheet
          citation={selectedCitation}
          onClose={() => setOpened(null)}
          onRemove={removeSelected}
          onCommentChange={commentSelectedCitation}
          canChangeComment={
            commentSelectedCitation
              ? (comment) => {
                  const updated = draftWithComment(comment);
                  return !updated || assistantCitationDraftWithinLimit(updated.text);
                }
              : undefined
          }
        />
      ) : null}
      {/* bottega: Open Design options sheet when tapping the Design skill chip. */}
      {selectedDesignSkill && draftKey ? (
        <DesignOptionsSheet
          designOptions={selectedDesignSkill.designOptions}
          hasProjectDesignFile={hasProjectDesignFile}
          onChangeDesignOptions={(next) =>
            updateComposerDesignOptions(draftKey, selectedDesignSkill.contextId, next)
          }
          onClose={() => setOpened(null)}
          onRemove={removeSelected}
        />
      ) : selectedReference?.kind === "base-selection" ? (
        // bottega: Use the same draft range guard as other context chips on removal.
        <BaseDraftSheet
          key={selectedReference.contextId}
          contextId={selectedReference.contextId}
          onClose={() => setOpened(null)}
          onRemove={removeSelected}
        />
      ) : selected && (selectedReference || selectedSkill) ? (
        <ComposerContextSheet
          label={
            selectedReference?.label ??
            selectedSkill?.displayName ??
            selectedSkill?.name ??
            gt({ context: "agent skill" })`Skill`
          }
          record={
            record ??
            (selectedSkill
              ? {
                  version: 1,
                  kind: "skill",
                  contextId: ComposerContextId.make("skill-preview"),
                  label: selectedSkill.name,
                  name: selectedSkill.name,
                }
              : undefined)
          }
          {...(selectedSkill?.description ? { skillDescription: selectedSkill.description } : {})}
          {...(selectedSkillPath && onOpenMention
            ? {
                onOpenSkill: () => {
                  setOpened(null);
                  onOpenMention(selectedSkillPath);
                },
              }
            : {})}
          onOpenThread={(thread) => {
            setOpened(null);
            openThreadLink(thread);
          }}
          // bottega: Reuse resolved project scope for ComposerContextSheet.
          environmentId={resolvedEnvironmentId}
          projectId={resolvedProjectId}
          records={draft.context?.records}
          attachments={draft.attachments}
          onClose={() => setOpened(null)}
          onRemove={removeSelected}
        />
      ) : null}
    </>
  );
}
export type {
  ComposerEditorHandle,
  ComposerEditorSelection,
  ComposerTextPaste,
} from "../native/T3ComposerEditor";
