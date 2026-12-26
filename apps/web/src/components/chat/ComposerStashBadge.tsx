/**
 * [INPUT]: The saved prompt count, popover state, toggle action, and anchor ref.
 * [OUTPUT]: A pill-shaped Stash button inside the composer.
 * [POS]: ChatComposer renders this trigger alongside the prompt.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
// bottega: Use the composer icon set.
import { BookmarkIcon, ChevronDownIcon, ChevronUpIcon } from "~/bottega/icons";
import { memo, type Ref } from "react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

export const ComposerStashBadge = memo(function ComposerStashBadge({
  ref,
  ...props
}: {
  ref?: Ref<HTMLButtonElement>;
  count: number;
  menuOpen: boolean;
  popupId: string;
  /** Bumped per stash; each new key replays the pulse. 0 means never pulsed. */
  pulseKey: number;
  onToggleMenu: () => void;
}) {
  const gt = useGT();
  if (props.count === 0) return null;

  return (
    <Button
      ref={ref}
      size="xs"
      // bottega: Match the footer controls without shrinking the Stash target.
      className="[--control-radius:9999px]"
      variant={props.menuOpen ? "ghost" : "ghost-muted"}
      data-prompt-stash-badge="true"
      data-pressed={props.menuOpen || undefined}
      aria-label={
        props.menuOpen
          ? gt`Close stash`
          : gt`Stashed prompts: ${{ count: props.count }}. Open stash.`
      }
      aria-expanded={props.menuOpen}
      aria-controls={props.menuOpen ? props.popupId : undefined}
      onPointerDown={(event) => event.preventDefault()}
      onClick={props.onToggleMenu}
    >
      <BookmarkIcon aria-hidden="true" />
      <span className="@max-[340px]/composer-surface:sr-only">
        {gt({ context: "noun, saved prompts set aside for later" })`Stash`}
      </span>
      <span
        key={props.pulseKey}
        className={cn(
          "min-w-4 rounded-sm bg-muted px-1 text-center text-2xs font-medium leading-4 tabular-nums",
          props.pulseKey > 0 && "motion-safe:animate-stash-pulse-count",
        )}
      >
        {props.count}
      </span>
      {props.menuOpen ? (
        <ChevronUpIcon className="size-3" aria-hidden="true" />
      ) : (
        <ChevronDownIcon className="size-3" aria-hidden="true" />
      )}
    </Button>
  );
});
