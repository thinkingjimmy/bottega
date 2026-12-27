/**
 * [INPUT]: `template_install_request` Orchestration V2 turn items, visibility scope, shared display helpers, and `answerOpenArtifactTemplateInstallRequest`.
 * [OUTPUT]: Inline `TemplateInstallRequestCard` matching `SecretRequestCard` while pending and collapsing to a native single-line `WorkLogRow` once resolved.
 * [POS]: Renders in-chat official Open Artifact template installation approvals in `TimelineV2EventRow`.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Function from "effect/Function";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  templateInstallRequestAnswerInput,
  templateInstallRequestDisplay,
  templateInstallRequestFailureMessage,
  type TemplateInstallRequestItem,
} from "@t3tools/client-runtime/template-install-request";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactTemplateInstallDecision } from "@t3tools/contracts/bottega";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { T, useGT, useMessages } from "gt-react";
import {
  CheckIcon,
  LockIcon,
  MinusIcon,
  PackageIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { SPACE_TYPE_META, SpaceTypeIcon } from "~/bottega/space/spaceTypes";
import { useTemplateInstallRequestAnswerCommand } from "~/bottega/space/templates/useSpaceTemplates";
import { WorkLogRow } from "~/components/chat/WorkLog";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

export function TemplateInstallRequestCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: TemplateInstallRequestItem;
  readonly visibility: OrchestrationV2ProjectedTurnItem["visibility"];
}) {
  const { item } = props;
  const messages = useMessages();
  const display = templateInstallRequestDisplay(item, props.visibility, messages);

  if (display.kind === "answered" || display.kind === "pending-elsewhere") {
    const icon =
      display.kind === "pending-elsewhere" ? (
        <LockIcon className="size-3.5 text-icon-muted" aria-hidden />
      ) : display.outcome === "installed" || display.outcome === "auto_installed" ? (
        <CheckIcon className="size-3.5 text-icon-muted" aria-hidden />
      ) : display.outcome === "failed" ? (
        <TriangleAlertIcon className="size-3.5 text-destructive" aria-hidden />
      ) : (
        <MinusIcon className="size-3.5 text-icon-muted" aria-hidden />
      );

    return (
      <WorkLogRow
        data-v2-item-type={item.type}
        icon={icon}
        wrapLabel
        label={
          display.kind === "pending-elsewhere" ? (
            <>
              <bdi dir={textDirection(item.name)}>{item.name}</bdi> · {display.label}
            </>
          ) : (
            <bdi dir={textDirection(display.workLogLabel)}>{display.workLogLabel}</bdi>
          )
        }
      />
    );
  }

  return <PendingTemplateInstallRequestCard environmentId={props.environmentId} item={item} />;
}

function PendingTemplateInstallRequestCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: TemplateInstallRequestItem;
}) {
  const { item } = props;
  const gt = useGT();
  const messages = useMessages();
  const safetyId = useId();
  const errorId = useId();
  const answer = useTemplateInstallRequestAnswerCommand();

  const [submittingDecision, setSubmittingDecision] =
    useState<OpenArtifactTemplateInstallDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const submitting = submittingDecision !== null;
  const titleText = gt`Install official template · ${{ name: item.name }}`;
  const nameDirection = textDirection(item.name);
  const baseMeta = SPACE_TYPE_META[item.base];
  const editorLabel = messages(baseMeta.label);
  const hostLabel = item.hostLabel.trim();

  const send = async (decision: OpenArtifactTemplateInstallDecision) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmittingDecision(decision);
    setError(null);
    const input = templateInstallRequestAnswerInput(item, decision);
    const result = await answer({
      environmentId: props.environmentId,
      input,
    }).finally(() => {
      inFlight.current = false;
      setSubmittingDecision(null);
    });
    if (result._tag === "Success") return;
    if (!isAtomCommandInterrupted(result)) {
      Function.pipe(
        squashAtomCommandFailure(result),
        (failure) => templateInstallRequestFailureMessage(failure, messages),
        setError,
      );
    }
  };

  return (
    <section
      data-v2-item-type={item.type}
      aria-label={titleText}
      className="flex min-w-0 flex-col rounded-xl border border-border/60 bg-card p-1"
    >
      <div className="flex min-h-9 min-w-0 items-center gap-2 px-2.5 py-1.5">
        <PackageIcon aria-hidden className="size-4 shrink-0 text-warning" />
        <h3 dir={nameDirection} className="flex-1 truncate text-sm font-medium text-foreground">
          {titleText}
        </h3>
        <span id={safetyId} className="sr-only">
          {item.safetySummary}
        </span>
        <Popover>
          <PopoverTrigger
            type="button"
            openOnHover
            aria-describedby={safetyId}
            className="-mx-1 max-w-3/5"
          >
            <span className="flex min-h-6 cursor-pointer items-center gap-1.5 px-1 text-xs text-muted-foreground hover:text-foreground">
              <ShieldCheckIcon className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">
                <T>Pure template · Security scan passed</T>
              </span>
            </span>
          </PopoverTrigger>
          <PopoverPopup
            aria-label={titleText}
            side="top"
            align="end"
            width="sm"
            padding="compact"
            touchBackdrop
          >
            <div className="flex flex-col gap-2">
              <p dir={nameDirection} className="text-sm font-medium wrap-anywhere text-foreground">
                {item.name}
              </p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">
                  <T>Source</T>
                </dt>
                <dd className="min-w-0 truncate font-mono text-foreground">{item.repo}</dd>
                <dt className="text-muted-foreground">
                  <T>Version</T>
                </dt>
                <dd className="font-mono text-foreground">v{item.version}</dd>
                <dt className="text-muted-foreground">
                  <T>Editor</T>
                </dt>
                <dd className="text-foreground">{editorLabel}</dd>
                {hostLabel ? (
                  <>
                    <dt className="text-muted-foreground">
                      <T>Computer</T>
                    </dt>
                    <dd className="min-w-0 truncate text-foreground">{hostLabel}</dd>
                  </>
                ) : null}
              </dl>
              {item.safetySummary.trim() ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {item.safetySummary}
                </p>
              ) : null}
            </div>
          </PopoverPopup>
        </Popover>
      </div>

      <div className="flex min-w-0 flex-col gap-2.5 rounded-lg border border-border bg-background px-2.5 pt-2 pb-2.5">
        {item.reason.trim() ? (
          <p
            dir={textDirection(item.reason)}
            className="min-w-0 px-1 text-sm wrap-anywhere whitespace-pre-line text-muted-foreground"
          >
            {item.reason}
          </p>
        ) : null}

        <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-1">
          <span
            className={cn(
              "inline-flex h-5 items-center gap-1 rounded px-1.5 text-xs font-medium",
              baseMeta.washClass,
            )}
          >
            <SpaceTypeIcon type={item.base} className="size-3" strokeWidth={1.75} />
            {editorLabel}
          </span>
          <span className="font-mono text-xs text-muted-foreground">v{item.version}</span>
          {hostLabel ? <span className="text-xs text-muted-foreground">· {hostLabel}</span> : null}
          <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1">
            <Button type="button" disabled={submitting} onClick={() => void send("install")}>
              {submittingDecision === "install" ? <Spinner /> : null}
              <T>Install & continue</T>
            </Button>
            <Button
              type="button"
              variant="ghost-muted"
              disabled={submitting}
              onClick={() => void send("decline")}
            >
              <T>Not now</T>
            </Button>
          </div>
        </div>

        {error !== null ? (
          <p id={errorId} role="alert" className="px-1 text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
