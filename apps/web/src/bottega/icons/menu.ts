/**
 * [INPUT]: Menu item IDs and the icon names used by context menu contracts.
 * [OUTPUT]: A shared React icon for the palette and SVG geometry for DOM menus.
 * [POS]: Preserve the wire names, including those shared by opposite actions.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  AddToGroupIcon,
  ArchiveIcon,
  AutoSettleIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  ClockIcon,
  CopyIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  FolderIcon,
  FolderInputIcon,
  FolderPlusIcon,
  GitBranchIcon,
  HashIcon,
  Link2Icon,
  MailPlusIcon,
  MarkUnreadIcon,
  MinimizeIcon,
  MoveMachineIcon,
  OrganizeIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  ProjectFilterIcon,
  SettingsIcon,
  SquarePenIcon,
  SyncIcon,
  TextSearchIcon,
  TrashIcon,
  Undo2Icon,
  UngroupIcon,
  WakeIcon,
} from "../icons";
import { draw } from "./drawing";
import type { LineIcon } from "./line";

const icons: Readonly<Partial<Record<string, LineIcon>>> = {
  archive: ArchiveIcon,
  check: CheckIcon,
  "chevron-right": ChevronRightIcon,
  "circle-check": CircleCheckIcon,
  clock: ClockIcon,
  copy: CopyIcon,
  ellipsis: EllipsisIcon,
  folder: FolderIcon,
  "folder-plus": FolderPlusIcon,
  "git-branch": GitBranchIcon,
  hash: HashIcon,
  "list-tree": AddToGroupIcon,
  mail: MarkUnreadIcon,
  "mail-open": MarkUnreadIcon,
  "mail-plus": MailPlusIcon,
  "message-square": Link2Icon,
  "message-square-plus": SquarePenIcon,
  "monitor-up": MoveMachineIcon,
  pin: PinIcon,
  "pin-off": PinOffIcon,
  "refresh-cw": SyncIcon,
  settings: SettingsIcon,
  "square-arrow-down-left": MinimizeIcon,
  "square-arrow-out-up-right": ExternalLinkIcon,
  "text-search": TextSearchIcon,
  timer: AutoSettleIcon,
  trash: TrashIcon,
  "undo-2": Undo2Icon,
  ungroup: UngroupIcon,
};

export function menuIcon(name: string, actionId?: string): LineIcon | undefined {
  // File menus also send these names for opening and revealing a file.
  if (name === "folder-tree" && actionId === "filter-by-project") return ProjectFilterIcon;
  if (name === "pencil" && actionId === "rename") return PencilIcon;
  if (name === "clock" && actionId === "unsnooze") return WakeIcon;
  if (name === "circle-check" && actionId === "unsettle") return Undo2Icon;
  if (name === "list-tree" && actionId === "organize") return OrganizeIcon;
  if (name === "folder" && actionId === "move-workspace") return FolderInputIcon;
  return Object.hasOwn(icons, name) ? icons[name] : undefined;
}

let nextInstance = 0;

export function drawMenuIcon(svg: SVGSVGElement, name: string, actionId?: string): boolean {
  const icon = menuIcon(name, actionId);
  if (!icon) return false;
  svg.setAttribute("data-bottega-icon", icon.drawing);
  const nodes = draw<SVGElement>(
    icon.drawing,
    `menu-icon-${++nextInstance}`,
    (tag, attrs, children) => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [key, value] of Object.entries(attrs)) {
        const attribute = key.startsWith("stroke")
          ? key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())
          : key;
        node.setAttribute(attribute, String(value));
      }
      for (const child of children ?? []) node.appendChild(child);
      return node;
    },
  );
  for (const node of nodes) svg.appendChild(node);
  return true;
}
