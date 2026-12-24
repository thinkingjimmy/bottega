/**
 * [INPUT]: Verified artifact feedback, the active environment, and the selected card.
 * [OUTPUT]: Source link or access notice, selection, and additional notes inside a user message bubble.
 * [POS]: Shared by sent and queued artifact feedback on web and desktop.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  artifactFeedbackEntryText,
  artifactFeedbackMoreLabel,
  artifactFeedbackSelectionDetails,
  artifactFeedbackSelectionLabel,
  type ArtifactFeedbackPresentation,
} from "@t3tools/client-runtime/user-message";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import { ChevronDownIcon, LayoutTemplateIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { InlineButton } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { useEnvironmentScope, useEnvironmentScopeDenied } from "~/state/session";
import { useSpaceWorkbenchCardTarget } from "../space/spaceWorkbenchContext";
import { useOpenArtifact } from "./openArtifactPreview";

type Selection = NonNullable<
  Extract<ArtifactFeedbackPresentation["entries"][number], { kind: "note" }>["selection"]
>;

function FeedbackDisclosure({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <InlineButton
        tone="muted"
        touchTarget="padded"
        className="max-w-full [--inline-button-white-space:normal]"
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {label}
        <ChevronDownIcon aria-hidden className={cn("size-3", expanded && "rotate-180")} />
      </InlineButton>
      <div
        id={id}
        hidden={!expanded}
        className="order-last w-full border-t border-border/60 pt-1.5"
      >
        {expanded ? children : null}
      </div>
    </>
  );
}

function FeedbackSelection({ selection }: { readonly selection: Selection }) {
  const m = useMessages();
  const details = artifactFeedbackSelectionDetails(selection, m);
  if (selection.count === 0) return null;
  return details.description ? (
    <FeedbackDisclosure label={artifactFeedbackSelectionLabel(selection, m)}>
      <p className="wrap-anywhere">{details.description}</p>
      {details.itemLabels ? <p className="mt-1 wrap-anywhere">{details.itemLabels}</p> : null}
      {details.shown ? <p className="mt-1">{details.shown}</p> : null}
    </FeedbackDisclosure>
  ) : (
    <span>{artifactFeedbackSelectionLabel(selection, m)}</span>
  );
}

export function ArtifactFeedbackDetails({
  feedback,
  threadRef,
}: {
  readonly feedback: ArtifactFeedbackPresentation;
  readonly threadRef: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const sourceCard = feedback.sourceCard;
  const source =
    sourceCard && threadRef ? scopeThreadRef(threadRef.environmentId, sourceCard.threadId) : null;
  const environmentId = source?.environmentId ?? threadRef?.environmentId ?? null;
  const canOpen = useEnvironmentScope(environmentId, AuthPreviewOperateScope);
  const accessDenied = useEnvironmentScopeDenied(environmentId, AuthPreviewOperateScope);
  const openArtifact = useOpenArtifact(source);
  const spaceWorkbench = useSpaceWorkbenchCardTarget();
  const [first, ...more] = feedback.entries;
  const canOpenInWorkbench = Boolean(spaceWorkbench && feedback.artifactId && canOpen);

  return (
    <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
      {(sourceCard && canOpen) || canOpenInWorkbench ? (
        <InlineButton
          tone="muted"
          touchTarget="padded"
          className="max-w-full [--inline-button-white-space:normal]"
          aria-label={gt`Open artifact ${{ title: feedback.title }}`}
          onClick={() => {
            if (spaceWorkbench && feedback.artifactId) {
              spaceWorkbench.openArtifact({
                artifactId: feedback.artifactId,
                sourceThreadRef: source ?? undefined,
                itemId: sourceCard?.itemId,
                title: feedback.title,
              });
              return;
            }
            if (sourceCard) void openArtifact(sourceCard.itemId);
          }}
        >
          <LayoutTemplateIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 wrap-anywhere text-start">{feedback.title}</span>
        </InlineButton>
      ) : (
        <div className="min-w-0">
          <span className="flex min-w-0 items-center gap-1">
            <LayoutTemplateIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{feedback.title}</span>
          </span>
          {accessDenied ? (
            <p className="mt-0.5 wrap-anywhere">
              {gt`You need preview access to open this artifact.`}
            </p>
          ) : null}
        </div>
      )}
      {first?.kind === "note" && first.selection ? (
        <FeedbackSelection selection={first.selection} />
      ) : null}
      {more.length > 0 ? (
        <FeedbackDisclosure label={artifactFeedbackMoreLabel(more.length, m)}>
          <ol className="flex flex-col gap-2">
            {more.map((entry, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- The saved receipt fixes the position of each entry.
              <li key={index} className="min-w-0">
                <p className="wrap-anywhere whitespace-pre-wrap text-sm leading-relaxed text-message-foreground">
                  {artifactFeedbackEntryText(entry, m)}
                </p>
                {entry.kind === "note" && entry.selection ? (
                  <FeedbackSelection selection={entry.selection} />
                ) : null}
              </li>
            ))}
          </ol>
        </FeedbackDisclosure>
      ) : null}
      {feedback.legacyText !== undefined ? (
        <FeedbackDisclosure label={gt`View original legacy message`}>
          <pre className="wrap-anywhere whitespace-pre-wrap">{feedback.legacyText}</pre>
        </FeedbackDisclosure>
      ) : null}
    </div>
  );
}
