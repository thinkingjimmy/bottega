/**
 * [INPUT]: Lucide grid and navigation icons.
 * [OUTPUT]: Sidebar icons for Apps, pinned tables, Back, and expandable lists.
 * [POS]: Aligns sidebar drawings with the icon column or the start of thread titles.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  LayoutGridIcon,
  Table2Icon,
} from "lucide-react";

import { cn } from "~/lib/utils";

export function SidebarGridIcon({ table = false }: { table?: boolean }) {
  const Icon = table ? Table2Icon : LayoutGridIcon;
  return <Icon aria-hidden className="size-4 shrink-0" viewBox="1 1 22 22" />;
}

export function SidebarBackIcon() {
  return <ArrowLeftIcon aria-hidden className="relative start-0.5 size-4 shrink-0" />;
}

export function SidebarDisclosureIcon({
  expanded = false,
  variant = "shelf",
}: {
  expanded?: boolean;
  variant?: "shelf" | "folder" | "folder-multiline";
}) {
  const Icon = expanded ? ChevronUpIcon : ChevronDownIcon;
  if (variant === "shelf") {
    return <Icon aria-hidden className="relative start-0.75 size-4 shrink-0" />;
  }

  // Fit the box to the chevrons' round caps without changing their height.
  return (
    <Icon
      aria-hidden
      viewBox="5 0 14 24"
      className={cn(
        "aspect-[14/24] h-4 w-auto shrink-0",
        // Only one-line rows have a provider icon before the title.
        variant === "folder" && "ms-(--sidebar-row-indent)",
      )}
    />
  );
}
