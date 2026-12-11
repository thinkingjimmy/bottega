/**
 * [INPUT]: An App's glyph, icon size, tone, actions, and read-only preview content.
 * [OUTPUT]: Shared listing header, App icon, and preview frames.
 * [POS]: The shared visual structure of the App directory and built-in listings.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T } from "gt-react";
import { PanelRightIcon } from "lucide-react";
import { useId, type ComponentType, type ReactNode } from "react";
import { cn } from "~/lib/utils";

const iconSizes = {
  sm: {
    frame: "size-9 rounded-lg shadow-sm/15",
    decoration: "-right-2.5 -bottom-4.5 size-9 ring-3",
  },
  md: {
    frame: "size-15 rounded-2xl shadow-md/15",
    decoration: "-right-4 -bottom-8 size-15 ring-8",
  },
  lg: {
    frame: "size-20 rounded-3xl shadow-md/15 sm:size-28",
    decoration: "-right-8 -bottom-13 size-28 ring-8",
  },
};

export function AppListingIcon({
  icon: Icon,
  tone,
  size = "lg",
}: {
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  tone: string;
  size?: keyof typeof iconSizes;
}) {
  const { frame, decoration } = iconSizes[size];
  return (
    <span
      aria-hidden
      className={cn(
        "relative isolate grid shrink-0 place-items-center overflow-hidden border bg-linear-to-br from-white/20 to-transparent text-white",
        frame,
        tone,
      )}
    >
      <span
        className={cn(
          "absolute -z-10 rounded-full border border-white/15 ring-white/10",
          decoration,
        )}
      />
      <Icon className="size-[54%]" strokeWidth={1.65} />
    </span>
  );
}

export function AppListingHeader({
  icon,
  title,
  description,
  actions,
}: {
  icon: ReactNode;
  title: ReactNode;
  description: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start gap-4 py-2 sm:gap-6">
      {icon}
      <div className="flex min-w-0 flex-[1_1_15rem] flex-col justify-between gap-2 self-stretch">
        <div>
          <h1 className="text-2xl leading-tight font-semibold tracking-tight break-words sm:text-3xl">
            {title}
          </h1>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">{actions}</div>
      </div>
    </div>
  );
}

export function AppListingPreviews({ children }: { children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="space-y-3 pt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={titleId} className="text-xl font-semibold">
          <T>Preview</T>
        </h2>
        <span className="text-xs text-muted-foreground">
          <T>Example data</T>
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-3">
        {children}
      </div>
    </section>
  );
}

export function AppPreviewFrame({
  icon,
  title,
  caption,
  description,
  tone,
  children,
}: {
  icon: ReactNode;
  title: ReactNode;
  caption: ReactNode;
  description: ReactNode;
  tone: string;
  children: ReactNode;
}) {
  return (
    <figure className={cn("flex min-w-0 flex-col rounded-2xl p-4 sm:p-5", tone)}>
      <figcaption className="mb-3">
        <h3 className="text-lg font-semibold">{caption}</h3>
        <p className="mt-0.5 text-sm opacity-85">{description}</p>
      </figcaption>
      <div
        inert
        className="min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-background text-foreground shadow-lg/15"
      >
        <div className="flex min-w-0 items-center gap-2 border-b border-border bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground">
          <span aria-hidden className="text-foreground [&_svg]:size-3.5">
            {icon}
          </span>
          <span className="min-w-0 flex-1 truncate">{title}</span>
          <PanelRightIcon aria-hidden className="size-3.5 shrink-0" />
        </div>
        {children}
      </div>
    </figure>
  );
}
