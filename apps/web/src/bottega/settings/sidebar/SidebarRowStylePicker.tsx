/**
 * [INPUT]: Active preset detection result, lucide-react icons, gt-react translations, and cn helper.
 * [OUTPUT]: SidebarRowStylePicker — V1 horizontal 5-pill preset & Custom › drill-in control for Level 1.
 * [POS]: Inline row style selector inside apps/web/src/bottega/settings/sidebar/SidebarAppearanceSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react";
import { ChevronRightIcon, SlidersHorizontalIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import type { SidebarRowPresetId } from "./sidebarRowPresets";

function PresetSketchIcon({ id }: { readonly id: SidebarRowPresetId }) {
  if (id === "default") {
    return (
      <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0">
        <rect x="2" y="2.5" width="5" height="2" rx="1" fill="currentColor" opacity="0.45" />
        <rect x="11" y="2.5" width="3" height="2" rx="1" fill="currentColor" opacity="0.35" />
        <rect x="2" y="6.8" width="12" height="2.4" rx="1.2" fill="currentColor" />
        <rect x="2" y="11.5" width="4.5" height="1.8" rx="0.9" fill="currentColor" opacity="0.4" />
        <circle cx="13" cy="12.4" r="1.1" fill="currentColor" opacity="0.5" />
      </svg>
    );
  }
  if (id === "compact") {
    return (
      <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0">
        <rect x="2" y="4.5" width="12" height="2.4" rx="1.2" fill="currentColor" />
        <rect x="2" y="9.5" width="6" height="1.9" rx="0.95" fill="currentColor" opacity="0.45" />
        <circle cx="13" cy="10.45" r="1.1" fill="currentColor" opacity="0.45" />
      </svg>
    );
  }
  if (id === "developer") {
    return (
      <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0">
        <rect x="2" y="2.2" width="5" height="1.8" rx="0.9" fill="currentColor" opacity="0.45" />
        <rect x="11" y="2.2" width="3" height="1.8" rx="0.9" fill="currentColor" opacity="0.35" />
        <rect x="2" y="6.4" width="12" height="2.3" rx="1.15" fill="currentColor" />
        <rect x="2" y="11.2" width="3.2" height="2" rx="1" fill="currentColor" opacity="0.65" />
        <rect x="6.4" y="11.2" width="3.2" height="2" rx="1" fill="currentColor" opacity="0.65" />
        <rect x="10.8" y="11.2" width="3.2" height="2" rx="1" fill="currentColor" opacity="0.65" />
      </svg>
    );
  }
  return (
    <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0">
      <rect x="2" y="6.7" width="9" height="2.6" rx="1.3" fill="currentColor" />
      <rect x="12.2" y="7" width="1.8" height="2" rx="1" fill="currentColor" opacity="0.4" />
    </svg>
  );
}

export function SidebarRowStylePicker({
  activeChoice,
  onSelectPreset,
  onOpenCustom,
}: {
  readonly activeChoice: SidebarRowPresetId | "custom";
  readonly onSelectPreset: (presetId: SidebarRowPresetId) => void;
  readonly onOpenCustom: () => void;
}) {
  const gt = useGT();

  const presetOptions: ReadonlyArray<{ readonly id: SidebarRowPresetId; readonly label: string }> =
    [
      { id: "default", label: gt("Default", { $context: "sidebar thread row preset" }) },
      { id: "compact", label: gt("Compact", { $context: "sidebar thread row preset" }) },
      { id: "developer", label: gt("Dev", { $context: "sidebar thread row developer preset" }) },
      { id: "minimal", label: gt("Minimal", { $context: "sidebar thread row preset" }) },
    ];

  const customSelected = activeChoice === "custom";

  return (
    <div
      role="radiogroup"
      aria-label={gt("Sidebar thread rows")}
      className="grid grid-cols-2 gap-1.5 @min-[25rem]/sidebar-row:grid-cols-5"
    >
      {presetOptions.map((option) => {
        const selected = activeChoice === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelectPreset(option.id)}
            className={cn(
              "inline-flex h-9 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              selected
                ? "border-primary bg-primary/5 text-foreground ring-1 ring-primary"
                : "border-border bg-background text-muted-foreground hover:border-foreground/20 hover:bg-muted/50 hover:text-foreground",
            )}
          >
            <PresetSketchIcon id={option.id} />
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
      <button
        type="button"
        role="radio"
        aria-checked={customSelected}
        onClick={onOpenCustom}
        className={cn(
          "group col-span-2 inline-flex h-9 min-w-0 cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @min-[25rem]/sidebar-row:col-span-1",
          customSelected
            ? "border-primary bg-primary/5 text-foreground ring-1 ring-primary"
            : "border-border bg-background text-muted-foreground hover:border-foreground/20 hover:bg-muted/50 hover:text-foreground",
        )}
      >
        <SlidersHorizontalIcon aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">
          {gt("Custom", { $context: "sidebar thread row custom layout button" })}
        </span>
        <ChevronRightIcon
          aria-hidden
          className="-mr-0.5 size-3 shrink-0 opacity-55 transition-opacity group-hover:opacity-100"
        />
      </button>
    </div>
  );
}
