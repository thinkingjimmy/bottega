/**
 * [INPUT]: Browser status content and its spacing classes.
 * [OUTPUT]: BrowserStatusLayout for centered, scrollable browser states.
 * [POS]: Shared by the browser's empty, discovery, and navigation error views.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

export function BrowserStatusLayout({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className="scrollbar-gutter-both flex size-full min-h-0 flex-col overflow-y-auto bg-background">
      <div className={cn("mx-auto my-auto flex w-full max-w-xl shrink-0 flex-col", className)}>
        {children}
      </div>
    </div>
  );
}
