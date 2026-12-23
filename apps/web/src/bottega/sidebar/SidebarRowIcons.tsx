/**
 * [INPUT]: Bottega grid and navigation icons.
 * [OUTPUT]: Sidebar icons for Apps, pinned tables, Back, and expandable lists.
 * [POS]: Aligns sidebar drawings with the icon column or the start of thread titles.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  AppsIcon,
  TableIcon,
} from "~/bottega/icons";

export function SidebarGridIcon({ table = false }: { table?: boolean }) {
  const Icon = table ? TableIcon : AppsIcon;
  return <Icon aria-hidden className="size-4 shrink-0" />;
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
  if (variant === "folder") {
    // Single-line folder rows right-align a compact 14px agent icon inside the 16px slot.
    return <Icon aria-hidden className="relative start-0.25 size-4 shrink-0" />;
  }

  // Fit the box to the chevrons' round caps without changing their height.
  return <Icon aria-hidden viewBox="3 0 18 24" className="aspect-[18/24] h-4 w-auto shrink-0" />;
}
