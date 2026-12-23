/**
 * [INPUT]: The checked-out branch and the matched pull request's base.
 * [OUTPUT]: A branch label that keeps the destination visible on narrow panels.
 * [POS]: Shared by the primary and secondary branch pickers in thread details.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ArrowRightIcon } from "~/bottega/icons";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { MiddleTruncate } from "~/components/ui/middle-truncate";

export function ThreadBranchLabel({
  branch,
  base,
}: {
  branch: string;
  base?: string | null | undefined;
}) {
  if (!base || base === branch)
    return <MiddleTruncate value={branch} variant="cap-aligned" className="w-full" aria-hidden />;
  return (
    <Tooltip>
      <TooltipTrigger render={<span dir="ltr" className="flex min-w-0 items-center gap-1.5" />}>
        <MiddleTruncate value={branch} variant="cap-aligned" className="min-w-0" aria-hidden />
        <ArrowRightIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
        <span className="max-w-[40%] shrink-0 truncate text-muted-foreground">{base}</span>
      </TooltipTrigger>
      <TooltipPopup>
        {branch} → {base}
      </TooltipPopup>
    </Tooltip>
  );
}
