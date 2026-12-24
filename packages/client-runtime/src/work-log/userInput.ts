/**
 * [INPUT]: Saved answers, original questions, and the provider option value matcher.
 * [OUTPUT]: Work-log previews and expanded question history with selected choices.
 * [POS]: Shared presentation for answered questions in the web and mobile timelines.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import type { UserInputAttachmentAnswerPayload } from "@t3tools/contracts/providerPolicy";
import { getQuestionAnswerText, questionAnswerEntries } from "@t3tools/shared/questionAnswers";
import { mSource, msg, type M } from "gt-i18n";
// bottega: Match saved answers against original question options in expanded history.
import { resolvePendingUserInputOptionValue } from "../state/pendingUserInput.ts";

export function userInputRequestQuestions(item: OrchestrationV2TurnItem | undefined) {
  return item?.type === "user_input_request" ? item.questions : undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function getQuestionAnswerValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(getQuestionAnswerValues);
  const nested = record(value);
  return nested ? getQuestionAnswerValues(nested.answers) : [];
}

export function noneSelectedLabel(resolve: M = mSource) {
  return resolve(msg("None selected"));
}
export function getQuestionAnswerHistory(
  answer: UserInputAttachmentAnswerPayload,
  questions: ReturnType<typeof userInputRequestQuestions>,
  resolve: M = mSource,
) {
  const entries = questionAnswerEntries(answer, questions).map(({ noneSelected, ...entry }) => ({
    ...entry,
    text: noneSelected ? noneSelectedLabel(resolve) : entry.text,
  }));
  const preview =
    entries
      .map((entry) => entry.text)
      .filter(Boolean)
      .join(" · ") ||
    entries.flatMap((entry) => entry.attachments.map((file) => file.name)).join(", ");
  return { entries, preview: preview.replace(/\s+/g, " ").trim() };
}

// bottega: Match each saved value against the choices that were offered when the question was asked.
export function getBottegaQuestionAnswerHistory(
  answer: UserInputAttachmentAnswerPayload,
  questions: ReadonlyArray<OrchestrationV2UserInputQuestion> = [],
  resolve: M = mSource,
) {
  const questionsById = new Map(questions.map((question) => [question.id, question]));
  const questionIds = new Set([
    ...questionsById.keys(),
    ...Object.keys(answer.questionTextById ?? {}),
    ...Object.keys(answer.answers),
    ...Object.keys(answer.attachmentsByQuestionId),
  ]);
  return Array.from(questionIds, (id) => {
    const question = questionsById.get(id);
    const rawValue = answer.answers[id];
    const selectedValues = new Set<string>();
    const writtenAnswers: string[] = [];
    for (const value of getQuestionAnswerValues(rawValue)) {
      const matchedValue = question ? resolvePendingUserInputOptionValue(question, value) : null;
      if (matchedValue === null) writtenAnswers.push(value);
      else selectedValues.add(matchedValue);
    }
    const isEmptyOptionalMultiSelect =
      question?.multiSelect &&
      !question.required &&
      Array.isArray(rawValue) &&
      rawValue.length === 0;

    return {
      id,
      question: answer.questionTextById?.[id] ?? question?.question,
      options: (question?.options ?? []).map((option) => {
        const value = option.value ?? option.label.trim();
        return {
          value,
          label: option.label,
          description: option.description === option.label ? null : option.description,
          selected: selectedValues.has(value),
        };
      }),
      writtenAnswer: isEmptyOptionalMultiSelect
        ? resolve(msg("None selected"))
        : getQuestionAnswerText(writtenAnswers),
      attachments: answer.attachmentsByQuestionId[id] ?? [],
    };
  });
}

export function getQuestionTextPreview(answer: UserInputAttachmentAnswerPayload): string {
  return Object.values(answer.questionTextById ?? {})
    .map((text) => text.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" · ");
}
