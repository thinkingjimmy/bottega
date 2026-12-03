import type { ReactNode } from "react";

// bottega: Collapse checkout and branch labels to icons in a narrow composer.
import { COMPOSER_NARROW_SR_ONLY_CLASS_NAME } from "~/bottega/composer/composerFrame";
import { cn } from "../lib/utils";
import { THREAD_DETAILS_PANEL_LABEL_CLASS } from "./chat/threadDetailsPanelStyles";

export function ComposerContextLabel({
  children,
  displayMode = "toolbar",
}: {
  children: ReactNode;
  displayMode?: "toolbar" | "panel";
}) {
  return (
    <span
      data-composer-label
      className={cn(
        "min-w-0",
        displayMode === "panel"
          ? "flex-1 overflow-x-clip overflow-y-visible text-left"
          : cn(
              "max-w-[240px] group-data-[compact]/composer-context:max-w-0",
              // bottega: Keep only icons for checkout and branch controls in narrow composers.
              COMPOSER_NARROW_SR_ONLY_CLASS_NAME,
            ),
      )}
    >
      <span
        data-composer-label-motion
        className={cn(
          "block w-full min-w-0 truncate",
          THREAD_DETAILS_PANEL_LABEL_CLASS,
          displayMode === "toolbar" &&
            "max-w-[240px] transition-opacity duration-180 ease-drawer group-data-[compact]/composer-context:opacity-0 motion-reduce:transition-none",
        )}
      >
        {children}
      </span>
    </span>
  );
}
