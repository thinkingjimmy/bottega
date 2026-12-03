/**
 * [INPUT]: Setup steps whose state the caller derives from live account, network, and device data.
 * [OUTPUT]: A numbered step rail that expands only the current step.
 * [POS]: Shared layout for every connection guide in Sharing & access.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { cn } from "~/lib/utils";

export interface SetupStep {
  readonly id: string;
  readonly title: ReactNode;
  readonly state: "done" | "current" | "todo";
  /** Shown after the title once the step is done. */
  readonly summary?: ReactNode;
  /** A quiet action beside the title, such as switching to the other connection method. */
  readonly aside?: ReactNode;
  readonly content?: ReactNode;
}

export function StepList({ steps }: { readonly steps: ReadonlyArray<SetupStep> }) {
  const gt = useGT();
  const heading = useRef<HTMLHeadingElement>(null);
  const currentId = steps.find((step) => step.state === "current")?.id ?? null;
  const previous = useRef(currentId);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Move keyboard focus to the next step after live progress advances it.
  useEffect(() => {
    if (previous.current !== null && previous.current !== currentId) heading.current?.focus();
    previous.current = currentId;
  }, [currentId]);

  return (
    <ol aria-label={gt("Connection progress")} className="grid">
      {steps.map((step, index) => {
        const current = step.state === "current";
        const done = step.state === "done";
        return (
          <li
            key={step.id}
            aria-current={current ? "step" : undefined}
            className="relative grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3.5 pb-4.5 last:pb-0"
          >
            {index < steps.length - 1 ? (
              <span aria-hidden className="absolute start-3.5 top-8 bottom-0.5 w-px bg-border" />
            ) : null}
            <span
              aria-hidden
              className={cn(
                "relative grid size-7 place-items-center rounded-full border text-xs font-semibold",
                current && "border-primary bg-primary text-primary-foreground",
                done && "border-transparent bg-success/12 text-success",
                step.state === "todo" && "border-border bg-background text-muted-foreground",
              )}
            >
              {done ? <CheckIcon className="size-3.5" /> : index + 1}
            </span>
            <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {done ? (
                <span className="sr-only">
                  <T>Completed</T>
                </span>
              ) : null}
              <h3
                ref={current ? heading : undefined}
                tabIndex={current ? -1 : undefined}
                className={cn(
                  "outline-none",
                  current ? "text-base font-semibold" : "text-sm",
                  step.state === "todo" && "text-muted-foreground",
                )}
              >
                {step.title}
              </h3>
              {done && step.summary ? (
                <span className="text-sm text-muted-foreground">· {step.summary}</span>
              ) : null}
              {step.aside}
            </div>
            {current && step.content ? (
              <div className="col-start-2 grid max-w-[520px] min-w-0 gap-3 pt-2.5 text-sm">
                {step.content}
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** A live wait for something that happens on the other device; progress advances on its own. */
export function StepWaiting({ children }: { readonly children: ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-2 text-xs text-muted-foreground">
      <span
        aria-hidden
        className="mt-0.5 size-3 shrink-0 animate-spin rounded-full border-2 border-muted-foreground/25 border-t-muted-foreground motion-reduce:animate-none"
      />
      {children}
    </p>
  );
}

/** Inline note inside a step: icon, a short title, and one muted line. */
export function StepNotice({
  icon,
  tone = "neutral",
  title,
  children,
}: {
  readonly icon: ReactNode;
  readonly tone?: "neutral" | "warning" | "danger";
  readonly title: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2.5 text-sm">
      <span
        aria-hidden
        className={cn(
          "mt-0.5 shrink-0 [&_svg]:size-4",
          tone === "warning" && "text-warning-foreground",
          tone === "danger" && "text-destructive",
          tone === "neutral" && "text-muted-foreground",
        )}
      >
        {icon}
      </span>
      <div className="grid min-w-0 gap-0.5">
        <p className="font-medium">{title}</p>
        {children ? <p className="text-muted-foreground">{children}</p> : null}
      </div>
    </div>
  );
}
