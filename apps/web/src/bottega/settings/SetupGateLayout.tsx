/**
 * [INPUT]: A provider's name and icon, the next step's title, description and actions, and a footer label.
 * [OUTPUT]: The centered "next step" screen of the provider settings pane, with "Show all settings" in its footer.
 * [POS]: Shared layout of ProviderSetupGate and AntigravitySetupGate, so every provider's setup step looks the same.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T } from "gt-react";
import type { ReactNode } from "react";

import { Button } from "../../components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../components/ui/empty";

export function SetupGateLayout({
  displayName,
  icon,
  media,
  title,
  description,
  actions,
  extra,
  error,
  footer,
  wide = false,
  onShowAll,
}: {
  readonly displayName: string;
  readonly icon: ReactNode;
  readonly media?: ReactNode;
  readonly title: string;
  readonly description: ReactNode;
  readonly actions?: ReactNode;
  readonly extra?: ReactNode;
  readonly error?: string | null;
  readonly footer: string;
  // For a terminal, whose output needs more than the usual column.
  readonly wide?: boolean;
  readonly onShowAll: () => void;
}) {
  return (
    <section
      aria-label={displayName}
      // Fills the fixed-height detail pane, less its padding, so the step sits in the middle.
      className="flex flex-col @min-[48rem]/providers:min-h-[max(29rem,calc(min(44rem,100dvh-11rem)-2.5rem))]"
    >
      <h2 className="flex min-h-7 items-center gap-2 text-base font-semibold text-foreground">
        {icon}
        {displayName}
      </h2>
      <Empty size="compact" className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">{media ?? icon}</EmptyMedia>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className={wide ? "max-w-xl" : undefined}>
          {actions ? (
            <div className="flex flex-wrap items-center justify-center gap-2">{actions}</div>
          ) : null}
          {extra}
          {error ? (
            <p role="alert" className="text-xs text-destructive [overflow-wrap:anywhere]">
              {error}
            </p>
          ) : null}
        </EmptyContent>
      </Empty>
      <p className="text-center text-xs text-muted-foreground">
        {footer}
        {" · "}
        <Button size="xs" variant="link" onClick={onShowAll}>
          <T>Show all settings</T>
        </Button>
      </p>
    </section>
  );
}
