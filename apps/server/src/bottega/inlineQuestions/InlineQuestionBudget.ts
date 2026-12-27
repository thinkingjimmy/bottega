/**
 * [INPUT]: Frozen main-thread messages (`InlineQuestionSnapshot`), frozen prior Q&A entries (`InlineQuestionStore`), and `@t3tools/provider-core/server/handoffBudget` (`historyCost`, `selectHistory`, `handoffByteCap`).
 * [OUTPUT]: Pure two-phase budget allocator (`buildPortableContext`) plus prompt builders for `first_turn_direct` and locked `native_fork` inline question runs.
 * [POS]: Context construction engine ensuring the anchored reply, corresponding user prompt, and strictly visible prior Q&A entries are never evicted in long conversations while guiding read-only recall via `bottega_inline_question_history`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { type MessageId, type ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_INLINE_QUESTION_TOOLS } from "@t3tools/contracts/bottega";
import type { OrchestrationV2HistoricalMessage } from "@t3tools/contracts/orchestrationV2";
import {
  DEFAULT_HANDOFF_TOKEN_CAP,
  handoffByteCap,
  historyCost,
  renderHistory,
  selectHistory,
} from "@t3tools/provider-core/server/handoffBudget";

import type { FrozenHistoryMessage } from "./InlineQuestionSnapshot.ts";
import type { InlineQuestionEntryRecord } from "./InlineQuestionStore.ts";

const INLINE_QUESTION_DEFAULT_BUDGET_BYTES = handoffByteCap(DEFAULT_HANDOFF_TOKEN_CAP);

const MIN_TARGET_EXCERPT_CHARS = 1_200;
const MIN_BACKGROUND_BUDGET_BYTES = 768;
const TRUNCATED_SUFFIX = "\n[...truncated to fit budget...]";

function truncateToUtf8Bytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  if (byteSizeOfString(text) <= maxBytes) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (byteSizeOfString(text.slice(0, mid)) <= maxBytes) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  let end = low;
  if (end > 0) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end -= 1;
    }
  }
  return text.slice(0, end);
}

export type FrozenPriorQaEntry = Pick<
  InlineQuestionEntryRecord,
  "id" | "userText" | "assistantText" | "createdAt"
>;

export interface InlineQuestionPortableContextInput {
  readonly mainThreadId: ThreadId;
  readonly frozenMessages: ReadonlyArray<FrozenHistoryMessage>;
  readonly sourceMessageId: MessageId;
  readonly anchorText: string;
  readonly anchorPrefix: string;
  readonly anchorSuffix: string;
  /** Must contain ONLY entries from `entry.snapshotPriorEntryIds` in chronological order. */
  readonly frozenPriorEntries: ReadonlyArray<FrozenPriorQaEntry>;
  readonly userText: string;
  readonly budgetBytes?: number | undefined;
}

export interface InlineQuestionPortableContextResult {
  readonly historicalMessages: ReadonlyArray<OrchestrationV2HistoricalMessage>;
  readonly context: string;
  readonly userPrompt: string;
  readonly omittedItems: number;
  readonly omittedItemIds: ReadonlyArray<string>;
  readonly omittedContextNotice: string | null;
  readonly reservedBytes: number;
  readonly totalBytes: number;
}

export interface InlineQuestionDirectPromptInput {
  readonly frozenMessages: ReadonlyArray<FrozenHistoryMessage>;
  readonly sourceMessageId: MessageId;
  readonly anchorText: string;
  readonly frozenPriorEntries: ReadonlyArray<FrozenPriorQaEntry>;
  readonly userText: string;
}

export interface InlineQuestionNativeForkPromptInput {
  readonly anchorText: string;
  readonly frozenPriorEntries: ReadonlyArray<FrozenPriorQaEntry>;
  readonly userText: string;
}

const READ_ONLY_GROUND_RULES = [
  "You are answering a read-only inline question anchored on an excerpt from the conversation.",
  "Do not modify files, run mutating commands, or invoke side-effecting tools.",
  "Answer concisely and directly in the same language as the user's question.",
].join(" ");

function buildRecallInstructions(omittedItems: number): string {
  const toolName = BOTTEGA_INLINE_QUESTION_TOOLS.history;
  if (omittedItems <= 0) {
    return `${READ_ONLY_GROUND_RULES} All frozen main-thread messages up to the send-time snapshot are included below.`;
  }
  return [
    READ_ONLY_GROUND_RULES,
    `${omittedItems} earlier or background messages from the frozen snapshot were omitted to stay within context budget (older revisions may fall outside the recent 20 omitted item IDs).`,
    `Before answering anything that could depend on rules, requirements, constraints, or decisions revised in another turn, call ${toolName} (mode="search" with relevant keywords, mode="turns" to page by turn range, or mode="item" to inspect a specific item in chunks).`,
    `Only facts present in the frozen snapshot or returned by ${toolName} are authoritative; if you cannot verify a detail, state the gap explicitly instead of guessing.`,
  ].join(" ");
}

function toHistoricalMessage(
  mainThreadId: ThreadId,
  msg: FrozenHistoryMessage,
  textOverride?: string,
): OrchestrationV2HistoricalMessage {
  return {
    role: msg.role,
    text: textOverride ?? msg.text,
    threadId: mainThreadId,
    runId: null,
    itemId: TurnItemId.make(msg.itemId),
    providerThreadId: null,
    status: "completed",
    kind: msg.role === "user" ? "user_message" : "assistant_message",
  };
}

function formatPriorQaBlock(entries: ReadonlyArray<FrozenPriorQaEntry>): string {
  if (entries.length === 0) return "";
  const formatted = entries
    .map(
      (entry, index) =>
        `[Prior inline Q&A #${index + 1}]\nUser: ${entry.userText}\nAssistant: ${entry.assistantText}`,
    )
    .join("\n\n");
  return `Previous Q&A on this exact excerpt (visible at send time):\n${formatted}`;
}

function formatUserQuestionPrompt(input: {
  readonly anchorText: string;
  readonly frozenPriorEntries: ReadonlyArray<FrozenPriorQaEntry>;
  readonly userText: string;
  readonly includeGroundRules: boolean;
}): string {
  const sections: string[] = [];
  if (input.includeGroundRules) {
    sections.push(READ_ONLY_GROUND_RULES);
  }
  sections.push(`Selected excerpt from the assistant reply:\n"""\n${input.anchorText}\n"""`);
  const priorBlock = formatPriorQaBlock(input.frozenPriorEntries);
  if (priorBlock.length > 0) {
    sections.push(priorBlock);
  }
  sections.push(`Inline question:\n${input.userText}`);
  return sections.join("\n\n");
}

/**
 * Crops an oversized target reply to a window centered on the anchored selection so the excerpt
 * and its immediate surrounding context always survive Phase 1 reservation.
 */
function cropTargetReplyAroundAnchor(input: {
  readonly text: string;
  readonly anchorText: string;
  readonly anchorPrefix: string;
  readonly anchorSuffix: string;
  readonly maxChars: number;
}): { readonly text: string; readonly cropped: boolean } {
  const { text, anchorText, anchorPrefix, anchorSuffix, maxChars } = input;
  if (text.length <= maxChars) {
    return { text, cropped: false };
  }

  let matchStart = -1;
  if (anchorPrefix.length > 0 || anchorSuffix.length > 0) {
    const composite = `${anchorPrefix}${anchorText}${anchorSuffix}`;
    const compositeIdx = text.indexOf(composite);
    if (compositeIdx >= 0) {
      matchStart = compositeIdx + anchorPrefix.length;
    }
  }
  if (matchStart < 0 && anchorText.length > 0) {
    matchStart = text.indexOf(anchorText);
  }

  const effectiveLimit = Math.max(MIN_TARGET_EXCERPT_CHARS, maxChars);
  if (matchStart < 0) {
    const headLen = Math.floor(effectiveLimit / 2);
    const tailLen = effectiveLimit - headLen;
    return {
      text: `${text.slice(0, headLen)}\n\n[...middle omitted to fit budget...]\n\n${text.slice(-tailLen)}`,
      cropped: true,
    };
  }

  const matchEnd = Math.min(text.length, matchStart + anchorText.length);
  const aroundBudget = Math.max(0, effectiveLimit - (matchEnd - matchStart));
  const before = Math.floor(aroundBudget / 2);
  const after = aroundBudget - before;
  let winStart = Math.max(0, matchStart - before);
  let winEnd = Math.min(text.length, matchEnd + after);
  if (winStart === 0) {
    winEnd = Math.min(text.length, effectiveLimit);
  } else if (winEnd === text.length) {
    winStart = Math.max(0, text.length - effectiveLimit);
  }
  const leading = winStart > 0 ? "[...earlier portion of reply omitted...]\n" : "";
  const trailing = winEnd < text.length ? "\n[...later portion of reply omitted...]" : "";
  return {
    text: `${leading}${text.slice(winStart, winEnd)}${trailing}`,
    cropped: true,
  };
}

function byteSizeOfString(value: string): number {
  return Buffer.byteLength(JSON.stringify(value));
}

/**
 * Two-phase budget allocator: Phase 1 reserves the anchored reply, user prompt, frozen prior Q&A,
 * and question; Phase 2 fills remaining budget with `selectHistory` and injects recall guidance.
 */
export function buildPortableContext(
  input: InlineQuestionPortableContextInput,
): InlineQuestionPortableContextResult {
  const budgetBytes = Math.max(2_048, input.budgetBytes ?? INLINE_QUESTION_DEFAULT_BUDGET_BYTES);
  const targetIndex = input.frozenMessages.findIndex(
    (msg) =>
      (msg.messageId !== null && msg.messageId === input.sourceMessageId) ||
      msg.itemId === input.sourceMessageId,
  );

  let userPromptIndex = -1;
  if (targetIndex > 0) {
    for (let i = targetIndex - 1; i >= 0; i -= 1) {
      if (input.frozenMessages[i]?.role === "user") {
        userPromptIndex = i;
        break;
      }
    }
  }

  const targetMsg = targetIndex >= 0 ? input.frozenMessages[targetIndex] : undefined;
  const userPromptMsg = userPromptIndex >= 0 ? input.frozenMessages[userPromptIndex] : undefined;

  let keptPriorEntries = [...input.frozenPriorEntries];
  let targetTextOverride: string | undefined;
  let userPromptTextOverride: string | undefined;
  const notices: string[] = [];

  const baseHeaderReserve = buildRecallInstructions(Math.max(1, input.frozenMessages.length));

  const computePhase1 = () => {
    const requiredIndexed: Array<{
      readonly index: number;
      readonly message: OrchestrationV2HistoricalMessage;
    }> = [];
    if (userPromptMsg !== undefined) {
      requiredIndexed.push({
        index: userPromptIndex,
        message: toHistoricalMessage(input.mainThreadId, userPromptMsg, userPromptTextOverride),
      });
    }
    if (targetMsg !== undefined) {
      requiredIndexed.push({
        index: targetIndex,
        message: toHistoricalMessage(input.mainThreadId, targetMsg, targetTextOverride),
      });
    }
    const prompt = formatUserQuestionPrompt({
      anchorText: input.anchorText,
      frozenPriorEntries: keptPriorEntries,
      userText: input.userText,
      includeGroundRules: false,
    });
    const requiredMessages = requiredIndexed.map((entry) => entry.message);
    const bytes = historyCost(requiredMessages, baseHeaderReserve) + byteSizeOfString(prompt);
    return { requiredIndexed, requiredMessages, prompt, bytes };
  };

  let phase1 = computePhase1();

  if (phase1.bytes > budgetBytes) {
    // Step 1a: Trim oldest prior inline Q&A entries first while keeping the most recent ones.
    let droppedPriorCount = 0;
    while (keptPriorEntries.length > 1 && phase1.bytes > budgetBytes) {
      keptPriorEntries = keptPriorEntries.slice(1);
      droppedPriorCount += 1;
      phase1 = computePhase1();
    }
    if (droppedPriorCount > 0) {
      notices.push(
        `Omitted ${droppedPriorCount} older inline Q&A ${droppedPriorCount === 1 ? "entry" : "entries"} on this excerpt to fit context budget.`,
      );
    }

    // Step 1b: Crop oversized target reply around the anchor excerpt.
    if (targetMsg !== undefined && phase1.bytes > budgetBytes) {
      const overflowBytes = phase1.bytes - budgetBytes;
      const targetCharAllowance = Math.max(
        MIN_TARGET_EXCERPT_CHARS,
        targetMsg.text.length - Math.ceil(overflowBytes * 1.1) - 512,
      );
      const cropped = cropTargetReplyAroundAnchor({
        text: targetMsg.text,
        anchorText: input.anchorText,
        anchorPrefix: input.anchorPrefix,
        anchorSuffix: input.anchorSuffix,
        maxChars: targetCharAllowance,
      });
      if (cropped.cropped) {
        targetTextOverride = cropped.text;
        notices.push(
          `The anchored assistant reply was windowed around the selected excerpt; call ${BOTTEGA_INLINE_QUESTION_TOOLS.history}(mode="item", itemId="${targetMsg.itemId}") to inspect omitted sections.`,
        );
        phase1 = computePhase1();
      }
    }

    // Step 1c: Crop oversized user prompt deterministically in UTF-8 bytes so Phase 1 fits budgetBytes.
    if (userPromptMsg !== undefined && phase1.bytes > budgetBytes) {
      const currentPromptBytes = byteSizeOfString(userPromptTextOverride ?? userPromptMsg.text);
      const overflowBytes = phase1.bytes - budgetBytes;
      const suffixBytes = byteSizeOfString(TRUNCATED_SUFFIX);
      const noticeReserveBytes = 256;
      const targetPromptBytes = Math.max(
        256,
        currentPromptBytes - overflowBytes - suffixBytes - noticeReserveBytes,
      );
      const sourceText = userPromptTextOverride ?? userPromptMsg.text;
      if (byteSizeOfString(sourceText) > targetPromptBytes) {
        userPromptTextOverride = `${truncateToUtf8Bytes(sourceText, targetPromptBytes)}${TRUNCATED_SUFFIX}`;
        notices.push(
          `The corresponding user prompt was truncated; call ${BOTTEGA_INLINE_QUESTION_TOOLS.history}(mode="item", itemId="${userPromptMsg.itemId}") for full text.`,
        );
        phase1 = computePhase1();
      }
    }

    // Step 1d: Drop remaining prior Q&A entries if still over budget.
    if (keptPriorEntries.length > 0 && phase1.bytes > budgetBytes) {
      const dropped = keptPriorEntries.length;
      keptPriorEntries = [];
      notices.push(
        `Omitted ${dropped} additional prior inline Q&A ${dropped === 1 ? "entry" : "entries"} due to tight context budget.`,
      );
      phase1 = computePhase1();
    }
  }

  const reservedIndices = new Set<number>();
  if (userPromptIndex >= 0) reservedIndices.add(userPromptIndex);
  if (targetIndex >= 0) reservedIndices.add(targetIndex);

  const backgroundIndexed: Array<{
    readonly index: number;
    readonly message: OrchestrationV2HistoricalMessage;
  }> = [];
  for (let i = 0; i < input.frozenMessages.length; i += 1) {
    if (reservedIndices.has(i)) continue;
    const msg = input.frozenMessages[i];
    if (msg === undefined) continue;
    backgroundIndexed.push({
      index: i,
      message: toHistoricalMessage(input.mainThreadId, msg),
    });
  }

  const remainingBudget = Math.max(0, budgetBytes - phase1.bytes);
  let selectedBackgroundIndexed: ReadonlyArray<{
    readonly index: number;
    readonly message: OrchestrationV2HistoricalMessage;
  }> = [];
  let omittedItemIds: ReadonlyArray<string> = [];
  let omittedItems = 0;
  let selectionContextSummary = "";

  if (backgroundIndexed.length > 0) {
    if (remainingBudget >= MIN_BACKGROUND_BUDGET_BYTES) {
      const selected = selectHistory({
        messages: backgroundIndexed.map((entry) => entry.message),
        coverage: `Frozen main-thread history for thread ${input.mainThreadId} (excluding the reserved anchored turn).`,
        budget: remainingBudget,
      });
      const selectedIds = new Set(selected.messages.map((message) => message.itemId));
      selectedBackgroundIndexed = backgroundIndexed.filter((entry) =>
        selectedIds.has(entry.message.itemId),
      );
      omittedItemIds = selected.omittedItemIds;
      omittedItems = selected.omittedItems;
      selectionContextSummary = selected.context;
    } else {
      omittedItemIds = backgroundIndexed.map((entry) => entry.message.itemId);
      omittedItems = backgroundIndexed.length;
      selectionContextSummary = `Frozen main-thread background history omitted (${omittedItems} items) because the reserved anchored turn consumed the available budget.`;
    }
  }

  let mutableBackground = [...selectedBackgroundIndexed];
  let mutableOmittedIds = [...omittedItemIds];
  let mutableOmittedItems = omittedItems;
  let mutableRequired = [...phase1.requiredIndexed];
  let finalPrompt = phase1.prompt;

  const buildFinalState = () => {
    const merged = [...mutableBackground, ...mutableRequired]
      .toSorted((left, right) => left.index - right.index)
      .map((entry) => entry.message);
    const contextLines = [
      buildRecallInstructions(mutableOmittedItems),
      ...(selectionContextSummary.length > 0 ? [selectionContextSummary] : []),
      ...(notices.length > 0 ? [`Context window note: ${notices.join(" ")}`] : []),
    ];
    const ctx = contextLines.join("\n\n");
    const renderedBytes =
      byteSizeOfString(renderHistory(merged, ctx)) + 2 + byteSizeOfString(finalPrompt);
    const total = Math.max(historyCost(merged, ctx) + byteSizeOfString(finalPrompt), renderedBytes);
    return { merged, context: ctx, totalBytes: total };
  };

  let finalState = buildFinalState();

  // Final hard-cap enforcement: drop oldest background items, then trim prompt/target text in UTF-8 bytes
  // so serialized history + notices + prompt never exceeds `budgetBytes`.
  while (finalState.totalBytes > budgetBytes && mutableBackground.length > 0) {
    const dropped = mutableBackground.shift();
    if (dropped !== undefined) {
      mutableOmittedIds.unshift(dropped.message.itemId);
      mutableOmittedItems += 1;
    }
    finalState = buildFinalState();
  }

  const suffixBytes = byteSizeOfString(TRUNCATED_SUFFIX);
  const minRequiredItemBytes = 128 + suffixBytes;

  for (let pass = 0; pass < 4 && finalState.totalBytes > budgetBytes; pass += 1) {
    const excessBytes = finalState.totalBytes - budgetBytes;
    const shrinkableIdx = mutableRequired.findIndex((entry) => entry.index === userPromptIndex);
    const fallbackTargetIdx = mutableRequired.findIndex((entry) => entry.index === targetIndex);
    const candidateIdx =
      shrinkableIdx >= 0 &&
      byteSizeOfString(mutableRequired[shrinkableIdx]!.message.text) > minRequiredItemBytes
        ? shrinkableIdx
        : fallbackTargetIdx >= 0 &&
            byteSizeOfString(mutableRequired[fallbackTargetIdx]!.message.text) >
              minRequiredItemBytes
          ? fallbackTargetIdx
          : -1;
    if (candidateIdx >= 0) {
      const candidate = mutableRequired[candidateIdx]!;
      const curBytes = byteSizeOfString(candidate.message.text);
      const keepBytes = Math.max(128, curBytes - excessBytes - suffixBytes - 64);
      const trimmed = `${truncateToUtf8Bytes(candidate.message.text, keepBytes)}${TRUNCATED_SUFFIX}`;
      if (byteSizeOfString(trimmed) < curBytes) {
        mutableRequired[candidateIdx] = {
          ...candidate,
          message: { ...candidate.message, text: trimmed },
        };
        finalState = buildFinalState();
        continue;
      }
    }
    break;
  }

  // F12 & F25: Reserve the user's question first when trimming an oversized prompt. Shorten the
  // anchored excerpt (and prior Q&A if needed) before ever touching `input.userText`, and disclose
  // any unavoidable question truncation explicitly in `notices`.
  if (finalState.totalBytes > budgetBytes) {
    let effectiveAnchor = input.anchorText;
    let effectivePriorEntries = input.frozenPriorEntries;
    let effectiveUserText = input.userText;

    const rebuildPromptWith = (
      anchor: string,
      priorEntries: ReadonlyArray<FrozenPriorQaEntry>,
      userText: string,
    ) => {
      finalPrompt = formatUserQuestionPrompt({
        anchorText: anchor,
        frozenPriorEntries: priorEntries,
        userText,
        includeGroundRules: false,
      });
      finalState = buildFinalState();
    };

    // Step 1: Trim `anchorText` to the budget remaining after preserving `input.userText`.
    const excerptNotice = "Selected excerpt was shortened to fit context budget.";
    if (!notices.includes(excerptNotice)) {
      notices.push(excerptNotice);
    }
    finalState = buildFinalState();
    const nonPromptBytesAfterExcerptNotice = finalState.totalBytes - byteSizeOfString(finalPrompt);
    const promptWithoutExcerptBytes = byteSizeOfString(
      formatUserQuestionPrompt({
        anchorText: "",
        frozenPriorEntries: effectivePriorEntries,
        userText: effectiveUserText,
        includeGroundRules: false,
      }),
    );
    const excerptBudgetBytes =
      budgetBytes - nonPromptBytesAfterExcerptNotice - promptWithoutExcerptBytes;
    if (excerptBudgetBytes > suffixBytes) {
      effectiveAnchor = `${truncateToUtf8Bytes(input.anchorText, excerptBudgetBytes - suffixBytes)}${TRUNCATED_SUFFIX}`;
    } else if (excerptBudgetBytes > 0) {
      effectiveAnchor = truncateToUtf8Bytes(input.anchorText, excerptBudgetBytes);
    } else {
      effectiveAnchor = "";
    }
    rebuildPromptWith(effectiveAnchor, effectivePriorEntries, effectiveUserText);

    // Step 2: If still over budget with prior Q&A entries, drop oldest prior entries before touching the question.
    if (finalState.totalBytes > budgetBytes && effectivePriorEntries.length > 0) {
      const priorNotice = "Earlier inline follow-ups were omitted to preserve the user's question.";
      if (!notices.includes(priorNotice)) {
        notices.push(priorNotice);
      }
      effectivePriorEntries = [];
      rebuildPromptWith(effectiveAnchor, effectivePriorEntries, effectiveUserText);
    }

    // Step 3: Only if `input.userText` alone exceeds the remaining budget, truncate `userText` and disclose it.
    if (finalState.totalBytes > budgetBytes) {
      const questionNotice = "The user's question exceeded the context budget and was truncated.";
      if (!notices.includes(questionNotice)) {
        notices.push(questionNotice);
      }
      finalState = buildFinalState();
      const nonPromptBytesFinal = finalState.totalBytes - byteSizeOfString(finalPrompt);
      const promptWithoutQuestionBytes = byteSizeOfString(
        formatUserQuestionPrompt({
          anchorText: effectiveAnchor,
          frozenPriorEntries: effectivePriorEntries,
          userText: "",
          includeGroundRules: false,
        }),
      );
      const questionBudgetBytes = Math.max(
        0,
        budgetBytes - nonPromptBytesFinal - promptWithoutQuestionBytes,
      );
      if (questionBudgetBytes > suffixBytes) {
        effectiveUserText = `${truncateToUtf8Bytes(input.userText, questionBudgetBytes - suffixBytes)}${TRUNCATED_SUFFIX}`;
      } else {
        effectiveUserText = truncateToUtf8Bytes(input.userText, questionBudgetBytes);
      }
      rebuildPromptWith(effectiveAnchor, effectivePriorEntries, effectiveUserText);
    }

    // Final byte-exact safety clamp if structural framing alone still exceeds an unusually tiny budget.
    if (finalState.totalBytes > budgetBytes) {
      const nonPromptBytes = finalState.totalBytes - byteSizeOfString(finalPrompt);
      const ellipsisBytes = byteSizeOfString("…");
      const maxPromptBytes = Math.max(0, budgetBytes - nonPromptBytes);
      finalPrompt =
        maxPromptBytes > ellipsisBytes
          ? `${truncateToUtf8Bytes(finalPrompt, maxPromptBytes - ellipsisBytes)}…`
          : truncateToUtf8Bytes(finalPrompt, maxPromptBytes);
      finalState = buildFinalState();
    }
  }

  return {
    historicalMessages: finalState.merged,
    context: finalState.context,
    userPrompt: finalPrompt,
    omittedItems: mutableOmittedItems,
    omittedItemIds: mutableOmittedIds,
    omittedContextNotice: notices.length > 0 ? notices.join(" ") : null,
    reservedBytes: phase1.bytes,
    totalBytes: finalState.totalBytes,
  };
}

/**
 * Builds the standalone prompt for `first_turn_direct` runs (main thread turn 1 still streaming,
 * no completed/waiting turn exists yet to fork).
 */
export function buildFirstTurnDirectPrompt(input: InlineQuestionDirectPromptInput): {
  readonly context: string;
  readonly userPrompt: string;
} {
  const targetIndex = input.frozenMessages.findIndex(
    (msg) =>
      (msg.messageId !== null && msg.messageId === input.sourceMessageId) ||
      msg.itemId === input.sourceMessageId,
  );
  const targetMsg = targetIndex >= 0 ? input.frozenMessages[targetIndex] : undefined;
  const firstUserMsg = input.frozenMessages.find((msg) => msg.role === "user");

  const contextSections = [
    `${READ_ONLY_GROUND_RULES} The main conversation is currently generating its first reply; answer strictly from the frozen snapshot below.`,
  ];
  if (firstUserMsg !== undefined) {
    contextSections.push(`Original user request:\n${firstUserMsg.text}`);
  }
  if (targetMsg !== undefined) {
    contextSections.push(`Assistant reply so far (frozen at send time):\n${targetMsg.text}`);
  }

  return {
    context: contextSections.join("\n\n"),
    userPrompt: formatUserQuestionPrompt({
      anchorText: input.anchorText,
      frozenPriorEntries: input.frozenPriorEntries,
      userText: input.userText,
      includeGroundRules: false,
    }),
  };
}

/**
 * Builds the concise prompt for a locked `native_fork` run (whose native provider thread already
 * holds the exact locked main-thread turn history up to the frozen boundary).
 */
export function buildNativeForkPrompt(input: InlineQuestionNativeForkPromptInput): string {
  return formatUserQuestionPrompt({
    anchorText: input.anchorText,
    frozenPriorEntries: input.frozenPriorEntries,
    userText: input.userText,
    includeGroundRules: true,
  });
}
