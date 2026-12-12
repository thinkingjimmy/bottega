/**
 * [INPUT]: Saved answers, original questions, and the provider option value matcher.
 * [OUTPUT]: Work-log previews and expanded question history with selected choices.
 * [POS]: Shared presentation for answered questions in the web and mobile timelines.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
  UserInputAttachmentAnswerPayload,
} from "@t3tools/contracts";
import { composerContextProviderTextForDisplay } from "@t3tools/shared/composerContextReferences";
import { mFallback, msg, type M } from "gt-i18n";
// bottega: Match saved answers against original question options in expanded history.
import { resolvePendingUserInputOptionValue } from "../state/pendingUserInput.ts";

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

type AnsweredQuestion = Pick<OrchestrationV2UserInputQuestion, "id" | "options">;

export function userInputRequestQuestions(item: OrchestrationV2TurnItem | undefined) {
  return item?.type === "user_input_request" ? item.questions : undefined;
}

function getQuestionAnswerValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(getQuestionAnswerValues);
  const nested = record(value);
  return nested ? getQuestionAnswerValues(nested.answers) : [];
}

export function getQuestionAnswerText(
  value: unknown,
  question?: Pick<AnsweredQuestion, "options">,
): string {
  if (typeof value === "string") {
    // Options with an explicit value were submitted as that value, not their label.
    const option = question?.options.find((candidate) => candidate.value === value);
    // Answers holding context chips are stored in provider form.
    return option ? option.label : composerContextProviderTextForDisplay(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((entry) => getQuestionAnswerText(entry, question))
      .filter(Boolean)
      .join(", ");
  }
  const nested = record(value);
  return nested ? getQuestionAnswerText(nested.answers, question) : "";
}

export function getQuestionAnswerHistory(
  answer: UserInputAttachmentAnswerPayload,
  questions: ReturnType<typeof userInputRequestQuestions>,
  resolve: M = mFallback,
) {
  const ids = new Set([
    ...Object.keys(answer.questionTextById ?? {}),
    ...Object.keys(answer.answers),
    ...Object.keys(answer.attachmentsByQuestionId),
  ]);
  const entries = Array.from(ids, (id) => {
    const question = questions?.find((candidate) => candidate.id === id);
    const value = answer.answers[id];
    return {
      id,
      question: answer.questionTextById?.[id] || question?.question,
      text:
        question?.multiSelect && !question.required && Array.isArray(value) && value.length === 0
          ? resolve(msg("None selected"))
          : getQuestionAnswerText(value, question),
      attachments: answer.attachmentsByQuestionId[id] ?? [],
    };
  });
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
    const selectedValues = new Set<string>();
    const writtenAnswers: string[] = [];
    for (const value of getQuestionAnswerValues(answer.answers[id])) {
      const matchedValue = question ? resolvePendingUserInputOptionValue(question, value) : null;
      if (matchedValue === null) writtenAnswers.push(value);
      else selectedValues.add(matchedValue);
    }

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
      writtenAnswer: getQuestionAnswerText(writtenAnswers),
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

export function getQuestionAnswerPreview(
  answer: UserInputAttachmentAnswerPayload,
  questions?: ReadonlyArray<AnsweredQuestion>,
): string {
  const answers = Object.entries(answer.answers)
    .map(([questionId, value]) =>
      getQuestionAnswerText(
        value,
        questions?.find((question) => question.id === questionId),
      ),
    )
    .filter(Boolean);
  const attachments = Object.values(answer.attachmentsByQuestionId)
    .flat()
    .map((attachment) => attachment.name);
  return (
    answers.length > 0
      ? answers.join(" · ")
      : attachments.length > 0
        ? attachments.join(", ")
        : Object.values(answer.questionTextById ?? {}).join(" · ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

export function hasQuestionAnswer(answer: UserInputAttachmentAnswerPayload): boolean {
  return (
    Object.values(answer.answers).some((value) => getQuestionAnswerText(value)) ||
    Object.values(answer.attachmentsByQuestionId).some((attachments) => attachments.length > 0)
  );
}
