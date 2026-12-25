/**
 * [INPUT]: Browser navigation activity and outcome, Stop action, and the viewer's motion preference.
 * [OUTPUT]: A delayed address-field indicator and its matching refresh or stop icon.
 * [POS]: Shared desktop and streamed browser toolbar feedback in PreviewChromeRow.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import { RefreshIcon } from "~/components/ui/refresh-icon";
import { useDelayedStatus } from "~/hooks/useDelayedStatus";
import { useMediaQuery } from "~/hooks/useMediaQuery";

// Navigation reports activity, not bytes. Reserve the last stretch for the end event.
const advance = [
  { transform: "scaleX(0.03)", offset: 0 },
  { transform: "scaleX(0.35)", offset: 0.03 },
  { transform: "scaleX(0.55)", offset: 0.08 },
  { transform: "scaleX(0.72)", offset: 0.18 },
  { transform: "scaleX(0.85)", offset: 0.5 },
  { transform: "scaleX(0.9)", offset: 1 },
];

export function useBrowserLoadProgress(
  loading: boolean,
  loadSucceeded: boolean,
  onStopLoading: () => void,
) {
  const gt = useGT();
  const barRef = useRef<HTMLSpanElement>(null);
  const [stopped, setStopped] = useState(false);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const pending = loading && !stopped;
  const visible = useDelayedStatus(pending ? "loading" : "idle", pending ? true : null, 160);
  const didFinish = useEffectEvent(() => loadSucceeded && !loading && !stopped);

  // Suppress the reveal until the browser acknowledges Stop.
  if (stopped && !loading) setStopped(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sync the address bar's Web Animations with navigation before the next paint
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar || !visible) return;
    for (const animation of bar.getAnimations()) animation.cancel();
    const reveal = bar.animate({ opacity: [0, 1] }, { duration: 90, fill: "forwards" });
    const growth = reduced ? null : bar.animate(advance, { duration: 15_000, fill: "forwards" });

    return () => {
      const { transform, opacity } = getComputedStyle(bar);
      reveal.cancel();
      growth?.cancel();
      if (!didFinish() || reduced) {
        bar.animate({ transform: [transform, transform], opacity: [opacity, 0] }, 90);
        return;
      }
      bar.animate(
        [
          { transform, opacity, easing: "ease-out" },
          { transform: "scaleX(1)", opacity, offset: 0.6 },
          { transform: "scaleX(1)", opacity: 0 },
        ],
        300,
      );
    };
  }, [visible, reduced]);

  return {
    stop() {
      setStopped(true);
      onStopLoading();
    },
    icon: visible ? <XIcon /> : <RefreshIcon />,
    progress: (
      <span
        ref={barRef}
        role="progressbar"
        aria-label={gt`Loading`}
        aria-hidden={!visible}
        className="pointer-events-none absolute inset-x-1 -bottom-px h-0.5 origin-left rounded-full bg-foreground/80 opacity-0 motion-reduce:scale-x-55"
      />
    ),
  };
}
