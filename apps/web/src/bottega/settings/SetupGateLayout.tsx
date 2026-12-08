/**
 * [INPUT]: A provider's name and icon, and the next step's title, description, actions, and optional extra content or error.
 * [OUTPUT]: The centered "next step" screen of the provider settings pane for legacy terminal and managed-Codex setup fallbacks, without extra header or footer chrome.
 * [POS]: Shared fallback layout of ProviderSetupGate when a provider does not use GuidedAgentSetup.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";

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
  wide = false,
}: {
  readonly displayName: string;
  readonly icon: ReactNode;
  readonly media?: ReactNode;
  readonly title: string;
  readonly description: ReactNode;
  readonly actions?: ReactNode;
  readonly extra?: ReactNode;
  readonly error?: string | null;
  // For a terminal, whose output needs more than the usual column.
  readonly wide?: boolean;
}) {
  return (
    <section aria-label={displayName} className="flex w-full min-w-0 flex-1 flex-col">
      <Empty size="compact" className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">{media ?? icon}</EmptyMedia>
          <EmptyTitle>
            <h2>{title}</h2>
          </EmptyTitle>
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
    </section>
  );
}
