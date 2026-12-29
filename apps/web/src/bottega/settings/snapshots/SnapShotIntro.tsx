/**
 * [INPUT]: The SnapShots setting, desktop availability and the app's motion preferences.
 * [OUTPUT]: A searchable heading and a localized, seekable example of window capture.
 * [POS]: Top of the SnapShots settings page, above device-specific controls.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  isModifierPairShortcut,
  snapShotShortcutModifierPair,
  type SnapShotShortcut,
} from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import { PauseIcon, PlayIcon, RotateCcwIcon, SkipBackIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { SettingsSearchTarget } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { isElectron } from "~/env";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";

import { SnapShotScene } from "./SnapShotScene";
import styles from "./snapShot.module.css";

const DURATION = 8400;
const CHAPTERS = [
  { start: 0, end: 2740, still: 2050 },
  { start: 2740, end: 4910, still: 3820 },
  { start: 4910, end: DURATION, still: 7000 },
];
const chapterAt = (time: number) => CHAPTERS.findLastIndex(({ start }) => time >= start);

function SnapShotPlayer({ autoPlay, suspended }: { autoPlay: boolean; suspended: boolean }) {
  const gt = useGT();
  const player = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(autoPlay);
  const [visible, setVisible] = useState(false);
  const [chapter, setChapter] = useState(0);
  const labels = [gt`Press both Shift keys`, gt`Capture the window`, gt`Add to draft`];
  const toggleLabel = playing ? gt`Pause` : gt({ context: "play a demonstration" })`Play`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Pause CSS playback when the player leaves the viewport or the document is hidden.
  useEffect(() => {
    const node = player.current;
    if (!node) return;
    let inView = false;
    const update = () => setVisible(inView && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry?.isIntersecting ?? false;
      update();
    });
    observer.observe(node);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  // Seek all layers together, including the delayed progress bars. CSS runs between cues.
  function seek(time: number, play: boolean) {
    for (const animation of player.current?.getAnimations({ subtree: true }) ?? []) {
      if (animation instanceof CSSAnimation) animation.currentTime = time;
    }
    setChapter(chapterAt(time));
    setPlaying(play);
  }

  const toggle = () => setPlaying(!playing);

  return (
    <div
      ref={player}
      className={cn(styles.player, "@container")}
      data-running={playing && visible && !suspended}
      style={{ "--duration": `${DURATION}ms` } as CSSProperties}
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="text-balance">{gt`Default shortcut on Mac`}</span>
        <div className="-me-2 flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost-muted"
            size="compact"
            title={gt`First frame`}
            onClick={() => seek(0, false)}
          >
            <SkipBackIcon />
            <span className="@max-md:sr-only">{gt`First frame`}</span>
          </Button>
          <span className="mx-1 h-3 border-s border-border" />
          <Button
            variant="ghost-muted"
            size="icon-sm"
            aria-label={toggleLabel}
            title={toggleLabel}
            onClick={toggle}
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </Button>
          <Button
            variant="ghost-muted"
            size="compact"
            title={gt`Replay`}
            onClick={() => seek(0, true)}
          >
            <RotateCcwIcon />
            <span className="@max-md:sr-only">{gt`Replay`}</span>
          </Button>
        </div>
      </div>
      <button
        type="button"
        aria-label={toggleLabel}
        onClick={toggle}
        className="block w-full cursor-pointer overflow-hidden rounded-xl -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <SnapShotScene />
      </button>
      <div className="grid grid-cols-3 gap-2 @md:gap-3">
        {CHAPTERS.map(({ start, end, still }, index) => (
          <button
            key={start}
            type="button"
            aria-current={chapter === index ? "step" : undefined}
            onClick={() => seek(autoPlay ? start : still, autoPlay)}
            className="flex min-w-0 cursor-pointer flex-col gap-2 rounded-sm pt-4 pb-1 text-left text-xs leading-snug text-muted-foreground -outline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-[current=step]:text-foreground"
          >
            <span className="h-0.75 w-full overflow-hidden rounded-full bg-foreground/10">
              <span
                className={cn("block size-full rounded-full bg-foreground", styles.meter)}
                style={{ animationDelay: `${start}ms`, animationDuration: `${end - start}ms` }}
                onAnimationStart={(event) => {
                  // Seeking also starts the skipped bars, in any order, so read the time instead.
                  const time = event.currentTarget.getAnimations()[0]?.currentTime;
                  if (typeof time === "number") setChapter(chapterAt(time));
                }}
                onAnimationEnd={
                  end === DURATION
                    ? (event) => {
                        if (event.elapsedTime > 0) seek(0, autoPlay);
                      }
                    : undefined
                }
              />
            </span>
            <span className="flex min-w-0 items-baseline gap-1.5 font-medium text-balance wrap-anywhere">
              <span
                aria-hidden="true"
                className="text-muted-foreground tabular-nums @max-md:hidden"
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              {labels[index]}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function SnapShotIntro({
  id,
  title,
  description,
  status,
  control,
  enabled,
  shortcut,
  animate,
  suspended,
}: {
  id: string;
  title: string;
  description: string;
  status: ReactNode;
  control: ReactNode;
  enabled: boolean;
  shortcut: SnapShotShortcut | undefined;
  animate: boolean;
  suspended: boolean;
}) {
  const gt = useGT();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const useShift =
    shortcut &&
    isModifierPairShortcut(shortcut) &&
    snapShotShortcutModifierPair(shortcut) === "shift";
  const autoPlay = animate && !reducedMotion;
  return (
    <div className="space-y-2">
      <SettingsSearchTarget id={id} className="space-y-2">
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2",
            isElectron && "drag-region",
          )}
        >
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <div className="flex items-center gap-3 [-webkit-app-region:no-drag]">{control}</div>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {useShift
            ? gt`With SnapShots on, press both Shift keys together to add a screenshot of the active window to your Bottega draft. You choose when to send the message.`
            : description}
        </p>
        {status ? <p className="text-xs text-muted-foreground">{status}</p> : null}
      </SettingsSearchTarget>
      <Collapsible key={String(enabled)} defaultOpen={!enabled}>
        {enabled ? (
          <CollapsibleTrigger
            render={(props, { open }) => (
              <Button {...props} size="xs" variant="outline">
                {open ? gt`Hide example` : gt`Show example`}
              </Button>
            )}
          />
        ) : null}
        <CollapsiblePanel animate={false} className="mt-3 overflow-visible">
          <SnapShotPlayer key={String(autoPlay)} autoPlay={autoPlay} suspended={suspended} />
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}
