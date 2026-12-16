/**
 * [INPUT]: Frame loading state, document key, accessible title, and reserved card height.
 * [OUTPUT]: Shared frame readiness hook (`useFrameReadiness`) and delayed loading skeleton overlay.
 * [POS]: Replaces blank remote gaps during slow loads of HtmlRenderFrame and McpAppFrame without flashing locally.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { Skeleton } from "~/components/ui/skeleton";

export const HTML_RENDER_SKELETON_DELAY_MS = 150;

/** Tracks iframe load readiness keyed to the active document so loading resets without effects. */
export function useFrameReadiness(documentKey: string | null) {
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  return {
    isLoaded: documentKey !== null && loadedKey === documentKey,
    markLoaded: () => {
      if (documentKey !== null) setLoadedKey(documentKey);
    },
  };
}

export function HtmlRenderLoadingSkeleton(props: {
  readonly loading: boolean;
  readonly title: string;
  readonly height: number;
}) {
  const gt = useGT();
  const [delayElapsed, setDelayElapsed] = useState(false);

  if (!props.loading && delayElapsed) {
    setDelayElapsed(false);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- delays skeleton appearance so fast local and cached loads never flash
  useEffect(() => {
    if (!props.loading) return;
    const timer = setTimeout(() => {
      setDelayElapsed(true);
    }, HTML_RENDER_SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [props.loading]);

  if (!props.loading || !delayElapsed) return null;

  const compact = props.height < 140;

  return (
    <div
      role="status"
      aria-label={gt`Loading ${{ title: props.title }}`}
      data-slot="html-render-loading-skeleton"
      className="pointer-events-none absolute inset-0 flex flex-col gap-3 overflow-hidden rounded-xl border border-border/60 bg-card/50 p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <Skeleton shape="pill" className="h-3.5 w-36 max-w-[55%]" />
        <Skeleton shape="pill" className="h-3 w-14" />
      </div>
      {compact ? (
        <div className="flex flex-1 flex-col justify-center gap-2">
          <Skeleton shape="block" className="h-3 w-4/5" />
          <Skeleton shape="block" className="h-3 w-3/5" />
        </div>
      ) : (
        <>
          <Skeleton shape="card" className="min-h-16 flex-1 w-full" />
          <div className="flex items-center gap-2">
            <Skeleton shape="block" className="h-3 w-1/3" />
            <Skeleton shape="block" className="h-3 w-1/5" />
          </div>
        </>
      )}
    </div>
  );
}
