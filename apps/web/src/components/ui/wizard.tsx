import { useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "../../lib/utils";
import { AnimatedHeight } from "../AnimatedHeight";
import { DialogPopup, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "./dialog";
import { ScrollArea } from "./scroll-area";

export function WizardPopup({
  children,
  size = "default",
  ...props
}: Omit<ComponentProps<typeof DialogPopup>, "className" | "style"> & {
  readonly size?: "default" | "wide";
}) {
  return (
    <DialogPopup {...props} className={size === "wide" ? "max-w-3xl" : "max-w-xl"}>
      <div className="flex min-h-0 flex-col overflow-x-clip">{children}</div>
    </DialogPopup>
  );
}

export function WizardHeader({
  title,
  description,
  identity,
  children,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly identity?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <DialogHeader>
      <DialogTitle className={identity ? "sr-only" : undefined}>{title}</DialogTitle>
      {identity}
      {description ? <DialogDescription>{description}</DialogDescription> : null}
      {children}
    </DialogHeader>
  );
}

export function WizardFooter({
  children,
  leading,
}: {
  readonly children: ReactNode;
  readonly leading?: ReactNode;
}) {
  return (
    <DialogFooter variant="bare" className={leading ? "sm:justify-between" : undefined}>
      {leading}
      {leading ? (
        <div className="flex flex-col-reverse gap-2 sm:flex-row">{children}</div>
      ) : (
        children
      )}
    </DialogFooter>
  );
}

export function WizardSteps({
  steps,
  currentStep,
  summaries,
  showSummaries = false,
  onStepChange,
  isStepDisabled,
}: {
  readonly steps: readonly string[];
  readonly currentStep: number;
  readonly summaries?: readonly (string | null)[];
  readonly showSummaries?: boolean;
  readonly isStepDisabled?: (step: number) => boolean;
  readonly onStepChange?: (step: number) => void;
}) {
  const gt = useGT();
  const Step = onStepChange ? "button" : "div";
  // bottega: A progress line (dots joined by a line) instead of a tab-like segmented bar.
  return (
    <ol className="mt-2 flex items-center gap-3" role="list" aria-label={gt`Setup progress`}>
      {steps.map((step, index) => (
        <li
          key={step}
          className={cn("flex min-w-0 items-center gap-3", index > 0 ? "flex-1" : "shrink-0")}
        >
          {index > 0 ? (
            <span
              aria-hidden
              className={cn(
                "h-0.5 min-w-4 flex-1 rounded-full transition-colors duration-200",
                index <= currentStep ? "bg-primary" : "bg-border",
              )}
            />
          ) : null}
          <Step
            {...(onStepChange
              ? { type: "button" as const, disabled: isStepDisabled?.(index) }
              : {})}
            className={cn(
              "-mx-1.5 -my-1 flex min-w-0 shrink-0 items-center gap-2 rounded-lg px-1.5 py-1 text-left text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              onStepChange &&
                "cursor-pointer hover:bg-muted hover:text-foreground disabled:cursor-default disabled:hover:bg-transparent",
              index <= currentStep && "text-foreground",
              index === currentStep &&
                "forced-colors:bg-[Highlight]! forced-colors:text-[HighlightText]! forced-colors:forced-color-adjust-none forced-colors:[&_*]:text-[HighlightText]! forced-colors:[&_*]:bg-transparent!",
            )}
            aria-current={index === currentStep ? "step" : undefined}
            aria-label={
              index < currentStep && summaries?.[index]
                ? gt`${{ step }}, step ${{ number: index + 1 }}, ${{ summary: summaries[index] }}`
                : gt`${{ step }}, step ${{ number: index + 1 }}`
            }
            onClick={onStepChange ? () => onStepChange(index) : undefined}
          >
            <span
              className={cn(
                "grid size-5.5 shrink-0 place-items-center rounded-full border-[1.5px] text-xs font-semibold transition-[background-color,border-color,box-shadow] duration-200",
                index < currentStep
                  ? "border-primary bg-primary text-primary-foreground"
                  : index === currentStep
                    ? "border-primary bg-card text-primary ring-3 ring-primary/15"
                    : "border-border bg-card text-muted-foreground",
              )}
              aria-hidden
            >
              {index < currentStep ? (
                <CheckIcon className="size-3.5 shrink-0" strokeWidth={3} />
              ) : (
                index + 1
              )}
            </span>
            <span
              className={cn(
                "min-w-0 truncate text-sm max-sm:hidden",
                index === currentStep && "font-semibold",
              )}
            >
              {step}
              {showSummaries && index < currentStep && summaries?.[index]
                ? `: ${summaries[index]}`
                : null}
            </span>
          </Step>
        </li>
      ))}
    </ol>
  );
}

export function WizardPanel({
  children,
  holdHeight = false,
  className,
}: {
  readonly children: ReactNode;
  readonly holdHeight?: boolean;
  readonly className?: string;
}) {
  return (
    <div
      data-slot="dialog-panel"
      // bottega: Content sits on the dialog surface; no tinted band between header and footer.
      className="flex min-h-0 min-w-0 flex-col"
    >
      <ScrollArea observeContent>
        <div className={cn("space-y-4 px-6 pt-3 pb-4", className)}>
          <AnimatedHeight holdHeight={holdHeight}>{children}</AnimatedHeight>
        </div>
      </ScrollArea>
    </div>
  );
}
