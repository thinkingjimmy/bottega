/**
 * [INPUT]: Local dev server port, inline metadata summary, action slot count, and active port-forward state.
 * [OUTPUT]: Compact 32px single-line server row content with live status dot and right-aligned preview affordance.
 * [POS]: Bottega presentation for ThreadServersPanel rows in the thread details inspector.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ArrowUpRightIcon } from "~/bottega/icons";

import { cn } from "~/lib/utils";

export function ThreadDetailsServerRowContent({
  port,
  meta,
  actionCount,
  forwarded,
}: {
  readonly port: number;
  readonly meta: string;
  readonly actionCount: number;
  readonly forwarded: boolean;
}) {
  const hoverReserveClass =
    !forwarded && actionCount === 2
      ? "group-hover:pe-7 group-focus-within:pe-7 pointer-coarse:pe-7 [@media(hover:none)]:pe-7"
      : "";
  const staticReserveClass = forwarded
    ? actionCount === 1
      ? "pe-6"
      : actionCount === 2
        ? "pe-12"
        : ""
    : "";

  return (
    <span
      className={cn(
        "flex min-w-0 flex-1 items-center gap-2.5",
        staticReserveClass,
        hoverReserveClass,
      )}
    >
      <span aria-hidden className="inline-flex size-4 shrink-0 items-center justify-center">
        <span className="size-2 rounded-full bg-success ring-2 ring-success/20" />
      </span>
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
        <span className="shrink-0 font-medium leading-4 tabular-nums text-foreground/85">
          localhost:{port}
        </span>
        {meta ? (
          <span className="min-w-0 truncate text-2xs font-normal leading-4 text-muted-foreground">
            {meta}
          </span>
        ) : null}
      </span>
      {!forwarded ? (
        <ArrowUpRightIcon
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground/55 transition-opacity duration-150",
            actionCount > 0 &&
              "group-hover:opacity-0 group-focus-within:opacity-0 pointer-coarse:opacity-0 [@media(hover:none)]:opacity-0",
          )}
        />
      ) : null}
    </span>
  );
}
