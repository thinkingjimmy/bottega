/**
 * [INPUT]: Lucide grid and navigation icons.
 * [OUTPUT]: Sidebar icons for Apps, pinned tables, Back, and expandable lists.
 * [POS]: Fits these narrower drawings to the visible edge of the sidebar's standard icon column.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  LayoutGridIcon,
  Table2Icon,
} from "lucide-react";

export function SidebarGridIcon({ table = false }: { table?: boolean }) {
  const Icon = table ? Table2Icon : LayoutGridIcon;
  return <Icon aria-hidden className="size-4 shrink-0" viewBox="1 1 22 22" />;
}

export function SidebarBackIcon() {
  return <ArrowLeftIcon aria-hidden className="relative start-0.5 size-4 shrink-0" />;
}

export function SidebarDisclosureIcon({ expanded = false }: { expanded?: boolean }) {
  const Icon = expanded ? ChevronUpIcon : ChevronDownIcon;
  return <Icon aria-hidden className="relative start-0.75 size-4 shrink-0" />;
}
