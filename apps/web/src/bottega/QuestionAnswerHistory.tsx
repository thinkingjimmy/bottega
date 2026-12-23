/**
 * [INPUT]: Original questions, saved answers, and environment-scoped attachment URLs.
 * [OUTPUT]: The expanded question text, read-only choices, and submitted attachments.
 * [POS]: The question disclosure body in the web and desktop chat timeline.
 * [PROTOCOL]: Update this header when making changes.
 */

import { getBottegaQuestionAnswerHistory } from "@t3tools/client-runtime/work-log/user-input";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import type { UserInputAttachmentAnswerPayload } from "@t3tools/contracts/providerPolicy";
import { T, useMessages } from "gt-react";
import { useAssetUrls } from "../assets/assetUrls";
import type { findRevealRef } from "../components/chat/markdownFindContext";
import { cn } from "../lib/utils";

export function QuestionAnswerHistory({
  environmentId,
  answer,
  questions,
  hidden,
  revealRef,
}: {
  environmentId: EnvironmentId;
  answer: UserInputAttachmentAnswerPayload;
  questions?: ReadonlyArray<OrchestrationV2UserInputQuestion> | undefined;
  hidden?: boolean;
  revealRef?: ReturnType<typeof findRevealRef>;
}) {
  const history = getBottegaQuestionAnswerHistory(answer, questions, useMessages());
  const attachments = history.flatMap((entry) => entry.attachments);
  const urls = useAssetUrls(
    environmentId,
    attachments.map((attachment) => ({ _tag: "attachment", attachmentId: attachment.id })),
  );

  return (
    <div
      ref={revealRef}
      hidden={hidden}
      data-thread-find-text="true"
      className="ms-8 mt-2 flex min-w-0 flex-col gap-3"
    >
      {history.map((entry) => (
        <div key={entry.id} className="flex min-w-0 flex-col gap-1.5">
          {entry.question ? (
            <p className="text-sm whitespace-pre-wrap wrap-anywhere text-muted-foreground">
              {entry.question}
            </p>
          ) : null}
          {entry.options.length > 0 ? (
            <ul role="list" className="ms-3 flex list-none flex-col gap-1.5">
              {entry.options.map((option) => (
                <li key={option.value} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      option.selected ? "bg-foreground" : "border border-muted-foreground",
                    )}
                  />
                  <div className="min-w-0">
                    <p
                      className={cn(
                        "text-sm whitespace-pre-wrap wrap-anywhere",
                        option.selected ? "font-medium text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {option.label}
                      {option.selected ? (
                        <span className="sr-only">
                          {" "}
                          <T>Selected</T>
                        </span>
                      ) : null}
                    </p>
                    {option.description ? (
                      <p className="text-xs whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                        {option.description}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          {entry.writtenAnswer ? (
            <p className="ms-3 text-sm whitespace-pre-wrap wrap-anywhere text-foreground">
              {entry.writtenAnswer}
            </p>
          ) : null}
          {entry.attachments.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {entry.attachments.map((attachment) => {
                const url = urls[attachments.indexOf(attachment)];
                return (
                  <a
                    key={attachment.id}
                    href={url ?? undefined}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm underline"
                  >
                    {attachment.type === "image" && url ? (
                      <img
                        src={url}
                        alt={attachment.name}
                        className="h-20 max-w-32 rounded object-contain"
                      />
                    ) : (
                      attachment.name
                    )}
                  </a>
                );
              })}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
