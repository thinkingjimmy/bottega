/**
 * [INPUT]: Grouped settings content and the row divider preference.
 * [OUTPUT]: SettingsGroup with a flat border and the standard dropdown radius.
 * [POS]: Shared card surface for Web and desktop Settings.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ComponentProps } from "react";

import { cn } from "../../lib/utils";

export function SettingsGroup({
  variant = "grouped",
  divided = true,
  className,
  ...props
}: ComponentProps<"div"> & {
  variant?: "grouped" | "plain";
  divided?: boolean;
}) {
  return (
    <div
      data-slot="settings-group"
      {...props}
      className={cn(
        "relative overflow-visible text-foreground",
        // bottega: Match the corner radius of the standard dropdown trigger.
        variant === "grouped" ? "rounded-lg border border-border/60 bg-card/40" : "space-y-1",
        variant === "grouped" &&
          divided &&
          "*:not-first:border-t *:not-first:border-border/50 [&>[data-slot=settings-row]]:rounded-none",
        className,
      )}
    />
  );
}
