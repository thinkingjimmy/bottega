/**
 * [INPUT]: WelcomePage's import report and ready agents, the product Dialog and Button, useCopyToClipboard.
 * [OUTPUT]: ImportReport, EMPTY_IMPORT_REPORT, OnboardingOutcome, ImportProblem, OnboardingReadyBody — the summary shown when setup did not fully finish, and its Details dialog.
 * [POS]: apps/web/src/bottega/onboarding's last page. WelcomePage shows it only when an import or the final save had a problem; otherwise setup opens Bottega directly.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedProjectRef } from "@t3tools/contracts";
import { CheckIcon, CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import { useGT, useLocale, part, plural } from "gt-react";
import { useState, type ReactNode } from "react";

import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogAction,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../components/ui/dialog";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";

/** A project whose history did not fully come in, and why. */
export interface ImportProblem {
  readonly key: string;
  readonly title: string;
  readonly path: string;
  // Threads left out, when the import got that far.
  readonly skippedThreads: number | null;
  readonly reason: string;
}

/** What an import brought in, and where setup lands afterwards. */
export interface ImportReport {
  readonly projectRef: ScopedProjectRef | undefined;
  readonly importedProjectCount: number;
  readonly importedThreadCount: number;
  readonly problems: ReadonlyArray<ImportProblem>;
}

export const EMPTY_IMPORT_REPORT: ImportReport = {
  projectRef: undefined,
  importedProjectCount: 0,
  importedThreadCount: 0,
  problems: [],
};

export interface OnboardingOutcome extends ImportReport {
  // The final save of the setup failed; Try again saves it again.
  readonly saveFailed: boolean;
}

export function OnboardingReadyBody({
  outcome,
  agents,
  retrying,
  onRetryImport,
}: {
  readonly outcome: OnboardingOutcome;
  readonly agents: ReadonlyArray<string>;
  readonly retrying: boolean;
  readonly onRetryImport: () => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const skipped = outcome.problems.reduce((sum, problem) => sum + (problem.skippedThreads ?? 0), 0);
  const problemTitle =
    skipped > 0
      ? gt`${plural({ count: skipped }, { one: part`${{ count: skipped }} thread was not imported`, other: part`${{ count: skipped }} threads were not imported` })}`
      : gt`${plural({ count: outcome.problems.length }, { one: part`${{ count: outcome.problems.length }} project was not imported`, other: part`${{ count: outcome.problems.length }} projects were not imported` })}`;
  const details = outcome.problems
    .map((problem) => `${problem.title} (${problem.path}): ${problem.reason}`)
    .join("\n");
  return (
    <div className="px-2.5">
      {agents.length > 0 ? (
        <SummaryRow
          tone="ok"
          label={gt`${plural({ count: agents.length }, { one: part`${{ count: agents.length }} agent ready`, other: part`${{ count: agents.length }} agents ready` })}`}
          meta={new Intl.ListFormat(locale, { type: "conjunction" }).format(agents)}
        />
      ) : null}
      {outcome.importedProjectCount > 0 ? (
        <SummaryRow
          tone="ok"
          label={gt`${plural({ count: outcome.importedProjectCount }, { one: part`${{ count: outcome.importedProjectCount }} project imported`, other: part`${{ count: outcome.importedProjectCount }} projects imported` })}`}
          meta={gt`${plural({ count: outcome.importedThreadCount }, { one: part`${{ count: outcome.importedThreadCount }} thread`, other: part`${{ count: outcome.importedThreadCount }} threads` })}`}
        />
      ) : null}
      {outcome.problems.length > 0 ? (
        <SummaryRow
          tone="warn"
          label={problemTitle}
          meta={
            <Button
              size="xs"
              variant="ghost-muted"
              className="-mr-2"
              onClick={() => setDetailsOpen(true)}
            >
              {gt`Details`}
            </Button>
          }
        />
      ) : null}
      {outcome.saveFailed ? (
        <SummaryRow
          tone="err"
          label={gt`Saving your setup`}
          meta={
            <span className="font-medium text-destructive-foreground">
              {gt({ context: "the final save of setup failed" })`Didn't finish`}
            </span>
          }
        />
      ) : null}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogPopup className="max-w-120">
          <DialogHeader>
            <DialogTitle>{problemTitle}</DialogTitle>
            <DialogDescription>
              {gt`Everything else came in. These stay in your agents' history, so you can try again any time.`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <ul className="border-b border-border">
              {outcome.problems.map((problem) => (
                <li key={problem.key} className="border-t border-border py-2.5">
                  <p className="flex justify-between gap-3">
                    <span className="min-w-0 text-sm font-medium break-words">{problem.title}</span>
                    {problem.skippedThreads ? (
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {gt`${plural({ count: problem.skippedThreads }, { one: part`${{ count: problem.skippedThreads }} thread`, other: part`${{ count: problem.skippedThreads }} threads` })}`}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-sm break-words text-muted-foreground">
                    {problem.reason}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-2xs text-muted-foreground">
                    {problem.path}
                  </p>
                </li>
              ))}
            </ul>
          </DialogPanel>
          <DialogFooter className="sm:justify-start">
            <Button
              variant="ghost-muted"
              className="-ml-3"
              onClick={() => copyToClipboard(details)}
            >
              {isCopied ? gt`Copied` : gt`Copy details`}
            </Button>
            <span className="flex-1" />
            <DialogAction
              disabled={retrying}
              onClick={() => {
                setDetailsOpen(false);
                onRetryImport();
              }}
            >
              {gt`Try again`}
            </DialogAction>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </div>
  );
}

function SummaryRow({
  tone,
  label,
  meta,
}: {
  readonly tone: "ok" | "warn" | "err";
  readonly label: string;
  readonly meta: ReactNode;
}) {
  return (
    <div className="flex min-h-10 items-center gap-3 border-border not-first:border-t">
      <span
        className={
          tone === "ok"
            ? "text-success-foreground"
            : tone === "warn"
              ? "text-warning-foreground"
              : "text-destructive-foreground"
        }
      >
        {tone === "ok" ? (
          <CheckIcon aria-hidden className="size-4" />
        ) : tone === "warn" ? (
          <TriangleAlertIcon aria-hidden className="size-4" />
        ) : (
          <CircleAlertIcon aria-hidden className="size-4" />
        )}
      </span>
      <span className="min-w-0 flex-1 text-sm text-foreground">{label}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{meta}</span>
    </div>
  );
}
