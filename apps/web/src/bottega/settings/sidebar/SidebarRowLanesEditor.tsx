/**
 * [INPUT]: Sidebar row layout state, @dnd-kit/core pointer sensor, UI Menu/Tooltip/Button primitives, and folder mode flags.
 * [OUTPUT]: SidebarRowLanesEditor — Level 2 4-lane drag-and-drop builder for customizing sidebar thread card rows.
 * [POS]: Drill-in customization workbench inside apps/web/src/bottega/settings/sidebar/SidebarAppearanceSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  DndContext,
  type DragMoveEvent,
  type DragStartEvent,
  DragOverlay,
  useDraggable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { T, useGT, useMessages } from "gt-react";
import {
  BotIcon,
  ChevronDownIcon,
  ClockIcon,
  CpuIcon,
  FolderIcon,
  GitBranchIcon,
  GripVerticalIcon,
  LaptopIcon,
  PlusIcon,
  SquareDashedIcon,
  TerminalIcon,
  TypeIcon,
} from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { IssueGlyph } from "~/components/issue/issuePresentation";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { SidebarPointerSensor } from "~/components/Sidebar.pointer";
import {
  SIDEBAR_ROW_ITEMS,
  type SidebarRowItemForm,
  type SidebarRowItemId,
  type SidebarRowLayout,
  type SidebarRowLine,
  type SidebarRowToken,
  findSidebarRowToken,
  insertSidebarRowSpacer,
  moveSidebarRowToken,
  resolveSidebarRowLayout,
  setSidebarRowTokenForm,
  sidebarRowItemForms,
  storedSidebarRowLayout,
} from "~/components/sidebar/sidebarRowLayout";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";

const LINES = ["top", "middle", "bottom", "hidden"] as const;
const FOLDER_OWNED_IDS: ReadonlySet<SidebarRowItemId> = new Set([
  "projectIcon",
  "projectName",
  "time",
]);

const INSERTION_MARK_CLASS_NAME = "-mx-[4px] h-5 w-0.5 shrink-0 rounded-full bg-primary";

const ITEM_ICONS: Record<Exclude<SidebarRowItemId, "spacer">, typeof TypeIcon> = {
  title: TypeIcon,
  projectIcon: SquareDashedIcon,
  projectName: FolderIcon,
  environment: LaptopIcon,
  branch: GitBranchIcon,
  terminals: TerminalIcon,
  subagents: BotIcon,
  pullRequest: PullRequestGlyph.pullRequest,
  issues: IssueGlyph.issue,
  agents: CpuIcon,
  time: ClockIcon,
};

type DropTarget = { readonly line: SidebarRowLine; readonly index: number };
type DragState = { readonly key: string; readonly target: DropTarget | null };

interface DragGeometry {
  readonly origin: { readonly x: number; readonly y: number };
  readonly lines: ReadonlyArray<{ readonly line: SidebarRowLine; readonly rect: DOMRect }>;
  readonly items: ReadonlyArray<{
    readonly key: string;
    readonly line: SidebarRowLine;
    readonly rect: DOMRect;
  }>;
}

function measureGeometry(root: HTMLElement, activatorEvent: Event): DragGeometry {
  const pointer = activatorEvent as PointerEvent;
  return {
    origin: { x: pointer.clientX ?? 0, y: pointer.clientY ?? 0 },
    lines: [...root.querySelectorAll<HTMLElement>("[data-layout-line]")].map((element) => ({
      line: element.dataset.layoutLine as SidebarRowLine,
      rect: element.getBoundingClientRect(),
    })),
    items: [...root.querySelectorAll<HTMLElement>("[data-layout-key]")].map((element) => ({
      key: element.dataset.layoutKey ?? "",
      line: element.dataset.layoutItemLine as SidebarRowLine,
      rect: element.getBoundingClientRect(),
    })),
  };
}

function dropTargetAt(
  geometry: DragGeometry,
  key: string,
  tokenId: SidebarRowItemId | undefined,
  point: { readonly x: number; readonly y: number },
): DropTarget | null {
  const lane = geometry.lines.find(
    ({ rect }) => point.y >= rect.top - 4 && point.y <= rect.bottom + 4,
  );
  if (!lane) return null;
  if (lane.line === "hidden" && tokenId === "title") return null;
  const index = geometry.items.filter(
    (item) =>
      item.line === lane.line &&
      item.key !== key &&
      (item.rect.bottom < point.y ||
        (item.rect.top <= point.y && item.rect.left + item.rect.width / 2 < point.x)),
  ).length;
  return { line: lane.line, index };
}

function tokenIdOf(layout: SidebarRowLayout, key: string | number): SidebarRowItemId {
  return findSidebarRowToken(layout, String(key))?.token.id ?? "spacer";
}

function useItemLabel() {
  const m = useMessages();
  return (id: SidebarRowItemId) =>
    m(SIDEBAR_ROW_ITEMS.find((item) => item.id === id)?.label ?? SIDEBAR_ROW_ITEMS[0].label);
}

function useFormLabel() {
  const gt = useGT();
  return (form: SidebarRowItemForm) =>
    form === "compact"
      ? gt("Icon only")
      : form === "wide"
        ? gt("Icon and name")
        : form === "truncate"
          ? gt("One line", { $context: "thread title stays on one line" })
          : gt("Wrap to two lines", { $context: "thread title may wrap" });
}

function ItemFace({ token }: { readonly token: SidebarRowToken }) {
  const label = useItemLabel();
  const formLabel = useFormLabel();
  if (token.id === "spacer") return null;
  const Icon = ITEM_ICONS[token.id];
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate">{label(token.id)}</span>
      {token.form ? (
        <span className="shrink-0 text-muted-foreground/70">{formLabel(token.form)}</span>
      ) : null}
    </span>
  );
}

function ItemChip({
  token,
  lifted,
  joined,
}: {
  readonly token: SidebarRowToken;
  readonly lifted?: boolean;
  readonly joined?: boolean;
}) {
  if (token.id === "spacer") {
    return (
      <span className="flex h-7 w-full items-center justify-center rounded-md border border-dashed border-muted-foreground/35 text-xs text-muted-foreground/60">
        <T context="flexible empty space in a layout">space</T>
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex h-7 max-w-72 items-center gap-1.5 rounded-md border border-border bg-background ps-1 pe-2 text-xs",
        lifted && "shadow-md",
        joined && "h-6 border-0 bg-transparent pe-0.5",
      )}
    >
      <GripVerticalIcon aria-hidden className="size-3 shrink-0 text-muted-foreground/50" />
      <ItemFace token={token} />
      {lifted && token.form ? (
        <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      ) : null}
    </span>
  );
}

function ItemFormMenu({
  layout,
  token,
  name,
  onChangeLayout,
}: {
  readonly layout: SidebarRowLayout;
  readonly token: SidebarRowToken;
  readonly name: string;
  readonly onChangeLayout: (next: SidebarRowLayout) => void;
}) {
  const gt = useGT();
  const formLabel = useFormLabel();
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt("Show {item} as", { item: name })}
          />
        }
      >
        <ChevronDownIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuGroup>
          <MenuGroupLabel>{gt("Show {item} as", { item: name })}</MenuGroupLabel>
          <MenuRadioGroup
            value={token.form}
            onValueChange={(form: SidebarRowItemForm) =>
              onChangeLayout(setSidebarRowTokenForm(layout, token.key, form))
            }
          >
            {sidebarRowItemForms(token.id).map((form) => (
              <MenuRadioItem key={form} value={form} closeOnClick>
                <span className="flex items-center gap-3">
                  <span className="flex-1">{formLabel(form)}</span>
                  <span className="flex size-3.5 shrink-0">
                    <MenuRadioItemIndicator />
                  </span>
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}

function DraggableChip({
  layout,
  token,
  line,
  dragging,
  folderOwned,
  onChangeLayout,
  onKeyMove,
}: {
  readonly layout: SidebarRowLayout;
  readonly token: SidebarRowToken;
  readonly line: SidebarRowLine;
  readonly dragging: boolean;
  readonly folderOwned: boolean;
  readonly onChangeLayout: (next: SidebarRowLayout) => void;
  readonly onKeyMove: (key: string, event: ReactKeyboardEvent) => void;
}) {
  const gt = useGT();
  const label = useItemLabel();
  const { attributes, listeners, setNodeRef } = useDraggable({ id: token.key });
  const name = label(token.id);
  const tooltipText = folderOwned
    ? gt("{item} · Owned by the folder header or title line in folder mode", { item: name })
    : name;

  const chip = (
    <span
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onKeyDown={(event) => onKeyMove(token.key, event)}
      data-layout-key={token.key}
      data-layout-item-line={line}
      aria-label={gt("Move {item}", { item: name })}
      className={cn(
        "cursor-grab touch-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing",
        token.id === "spacer" && "min-w-14 flex-1",
        folderOwned && token.form === null && "opacity-65",
        dragging && token.form === null && "opacity-40",
      )}
    >
      <ItemChip token={token} joined={token.form !== null} />
    </span>
  );
  if (token.id === "spacer") return chip;
  const tooltip = (
    <Tooltip>
      <TooltipTrigger render={chip} />
      <TooltipPopup side="top">{tooltipText}</TooltipPopup>
    </Tooltip>
  );
  if (token.form === null) return tooltip;
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center rounded-md border border-border bg-background pe-0.5",
        folderOwned && "opacity-65",
        dragging && "opacity-40",
      )}
    >
      {tooltip}
      <ItemFormMenu layout={layout} token={token} name={name} onChangeLayout={onChangeLayout} />
    </span>
  );
}

function Lane({
  layout,
  line,
  label,
  tokens,
  draggingKey,
  insertAt,
  refusesDrag,
  inFolders,
  onChangeLayout,
  onKeyMove,
}: {
  readonly layout: SidebarRowLayout;
  readonly line: SidebarRowLine;
  readonly label: string;
  readonly tokens: ReadonlyArray<SidebarRowToken>;
  readonly draggingKey: string | null;
  readonly insertAt: number | null;
  readonly refusesDrag: boolean;
  readonly inFolders: boolean;
  readonly onChangeLayout: (next: SidebarRowLayout) => void;
  readonly onKeyMove: (key: string, event: ReactKeyboardEvent) => void;
}) {
  const hidden = line === "hidden";
  const nodes: ReactNode[] = [];
  let position = 0;
  const marker = <span key="insert" aria-hidden className={INSERTION_MARK_CLASS_NAME} />;
  for (const token of tokens) {
    if (insertAt === position && token.key !== draggingKey) nodes.push(marker);
    if (token.key !== draggingKey) position++;
    nodes.push(
      <DraggableChip
        key={token.key}
        layout={layout}
        token={token}
        line={line}
        dragging={token.key === draggingKey}
        folderOwned={inFolders && FOLDER_OWNED_IDS.has(token.id)}
        onChangeLayout={onChangeLayout}
        onKeyMove={onKeyMove}
      />,
    );
  }
  if (insertAt !== null && insertAt >= position) nodes.push(marker);

  return (
    <div
      data-layout-line={line}
      role="group"
      aria-label={label}
      className={cn(
        "flex min-h-10.5 items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition-colors",
        hidden ? "border border-dashed border-border" : "bg-muted/50",
        insertAt !== null && "bg-accent/50 ring-1 ring-ring/50 ring-inset",
        refusesDrag && "opacity-50",
      )}
    >
      <span className="w-12 shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {nodes}
        {hidden && tokens.length === 0 && insertAt === null ? (
          <span className="text-xs text-muted-foreground/70">
            <T>Drop an item here to hide it.</T>
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function SidebarRowLanesEditor({
  layout,
  onChangeLayout,
  sensorRef,
  boringSidebarEnabled,
  boringSidebarMultilineRows,
  onEnableMultilineRows,
}: {
  readonly layout: SidebarRowLayout;
  readonly onChangeLayout: (next: SidebarRowLayout) => void;
  readonly sensorRef: RefObject<SidebarPointerSensor | null>;
  readonly boringSidebarEnabled: boolean;
  readonly boringSidebarMultilineRows: boolean;
  readonly onEnableMultilineRows: () => void;
}) {
  const gt = useGT();
  const label = useItemLabel();
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const geometryRef = useRef<DragGeometry | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusKeyRef = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const sensors = useSensors(
    useSensor(SidebarPointerSensor, {
      distance: 4,
      onAttach: (sensor) => {
        sensorRef.current = sensor;
      },
      onFinish: () => {
        sensorRef.current = null;
      },
    }),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Captures Escape during pointer drags and releases the sensor on unmount.
  useLayoutEffect(() => {
    const cancelOnEscape = (event: KeyboardEvent) => {
      const sensor = sensorRef.current;
      if (event.key !== "Escape" || dragRef.current === null || sensor === null) return;
      event.preventDefault();
      event.stopPropagation();
      sensor.cancel();
    };
    window.addEventListener("keydown", cancelOnEscape, true);
    return () => {
      window.removeEventListener("keydown", cancelOnEscape, true);
      sensorRef.current?.cancel();
    };
  }, [sensorRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Refocuses a keyboard-moved chip after it remounts inside another lane.
  useLayoutEffect(() => {
    const key = focusKeyRef.current;
    if (key === null) return;
    const element = rootRef.current?.querySelector<HTMLElement>(
      `[data-layout-key="${CSS.escape(key)}"]`,
    );
    if (!element) return;
    focusKeyRef.current = null;
    element.focus({ preventScroll: true });
  });

  const updateDrag = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  const handleDragStart = ({ active, activatorEvent }: DragStartEvent) => {
    geometryRef.current = rootRef.current ? measureGeometry(rootRef.current, activatorEvent) : null;
    updateDrag({ key: String(active.id), target: null });
  };

  const handleDragMove = ({ active, delta }: DragMoveEvent) => {
    const geometry = geometryRef.current;
    if (!geometry) return;
    const key = String(active.id);
    const target = dropTargetAt(geometry, key, findSidebarRowToken(layout, key)?.token.id, {
      x: geometry.origin.x + delta.x,
      y: geometry.origin.y + delta.y,
    });
    const current = dragRef.current;
    if (
      current?.key === key &&
      current.target?.line === target?.line &&
      current.target?.index === target?.index
    ) {
      return;
    }
    updateDrag({ key, target });
  };

  const endDrag = () => {
    geometryRef.current = null;
    updateDrag(null);
  };

  const handleDragEnd = () => {
    const current = dragRef.current;
    if (current?.target) {
      onChangeLayout(
        moveSidebarRowToken(layout, current.key, current.target.line, current.target.index),
      );
    }
    endDrag();
  };

  const lineLabels: Record<SidebarRowLine, string> = {
    top: gt("Top", { $context: "sidebar row line" }),
    middle: gt("Middle", { $context: "sidebar row line" }),
    bottom: gt("Bottom", { $context: "sidebar row line" }),
    hidden: gt("Hidden", { $context: "sidebar row items that are not shown" }),
  };

  const moveWithKey = (key: string, event: ReactKeyboardEvent) => {
    const found = findSidebarRowToken(layout, key);
    if (!found) return;
    const lineIndex = LINES.indexOf(found.line);
    const target: DropTarget | null =
      event.key === "ArrowLeft"
        ? found.index > 0
          ? { line: found.line, index: found.index - 1 }
          : null
        : event.key === "ArrowRight"
          ? found.index < layout[found.line].length - 1
            ? { line: found.line, index: found.index + 1 }
            : null
          : event.key === "ArrowUp" || event.key === "ArrowDown"
            ? (() => {
                const line = LINES[lineIndex + (event.key === "ArrowUp" ? -1 : 1)];
                if (!line || (line === "hidden" && found.token.id === "title")) return null;
                return { line, index: Math.min(found.index, layout[line].length) };
              })()
            : null;
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    if (target === null) return;
    const next = moveSidebarRowToken(layout, key, target.line, target.index);
    const item = label(found.token.id);
    if (findSidebarRowToken(next, key) === null) {
      const saved = resolveSidebarRowLayout(storedSidebarRowLayout(next))[found.line];
      focusKeyRef.current = (saved[found.index] ?? saved[found.index - 1])?.key ?? null;
      setAnnouncement(gt("Removed {item}.", { item }));
    } else {
      const moved = findSidebarRowToken(next, key)!;
      focusKeyRef.current =
        resolveSidebarRowLayout(storedSidebarRowLayout(next))[moved.line][moved.index]?.key ?? key;
      setAnnouncement(
        gt("{item} moved to {line}, position {position} of {count}.", {
          item,
          line: lineLabels[target.line],
          position: moved.index + 1,
          count: next[target.line].length,
        }),
      );
    }
    onChangeLayout(next);
  };

  const draggedToken = drag ? findSidebarRowToken(layout, drag.key)?.token : undefined;

  return (
    <DndContext
      sensors={sensors}
      autoScroll={false}
      accessibility={{
        screenReaderInstructions: {
          draggable: gt(
            "Use the arrow keys to move this item: left and right within its line, up and down to another line.",
          ),
        },
        announcements: {
          onDragStart: ({ active }) =>
            gt("Picked up {item}.", { item: label(tokenIdOf(layout, active.id)) }),
          onDragOver: () => undefined,
          onDragMove: () => undefined,
          onDragEnd: ({ active }) =>
            dragRef.current?.target
              ? gt("Dropped {item}.", { item: label(tokenIdOf(layout, active.id)) })
              : gt("Put {item} back.", { item: label(tokenIdOf(layout, active.id)) }),
          onDragCancel: ({ active }) =>
            gt("Put {item} back.", { item: label(tokenIdOf(layout, active.id)) }),
        },
      }}
      onDragStart={handleDragStart}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
      onDragCancel={endDrag}
    >
      <div ref={rootRef} className="flex flex-col gap-3 px-4 py-3.5">
        <div aria-live="polite" className="sr-only">
          {announcement}
        </div>

        {boringSidebarEnabled && !boringSidebarMultilineRows ? (
          <div className="flex items-center justify-between gap-2.5 rounded-lg border border-warning/30 bg-warning/8 px-3 py-2 text-xs leading-relaxed text-foreground">
            <span>
              <T>
                Project folders are set to single-line rows. Turn on two-line rows to preview custom
                items.
              </T>
            </span>
            <Button size="xs" variant="outline" onClick={onEnableMultilineRows}>
              {gt("Enable two-line")}
            </Button>
          </div>
        ) : boringSidebarEnabled ? (
          <p className="rounded-lg border border-border/60 bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
            <T>In Project folders, custom items merge onto the title line and second line.</T>
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            <T>Layout · drag items or use arrow keys</T>
          </span>
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            onClick={() =>
              onChangeLayout(
                insertSidebarRowSpacer(layout, "bottom", Number.POSITIVE_INFINITY).layout,
              )
            }
          >
            <PlusIcon aria-hidden />
            <T context="flexible empty space in a layout">Spacer</T>
          </Button>
        </div>

        <div className="flex flex-col gap-1.5">
          {LINES.map((line) => (
            <Lane
              key={line}
              layout={layout}
              line={line}
              label={lineLabels[line]}
              tokens={layout[line]}
              draggingKey={drag?.key ?? null}
              insertAt={drag?.target?.line === line ? drag.target.index : null}
              refusesDrag={line === "hidden" && draggedToken?.id === "title"}
              inFolders={boringSidebarEnabled}
              onChangeLayout={onChangeLayout}
              onKeyMove={moveWithKey}
            />
          ))}
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          <T>
            A thread's status, such as Working or Done, shows in place of its time. With the time
            hidden, the status stays at the end of the top line.
          </T>
        </p>
      </div>

      {/* Portal outside the sliding transform track so the drag overlay stays aligned with the pointer. */}
      {createPortal(
        <DragOverlay className="pointer-events-none" dropAnimation={null} zIndex={100}>
          {draggedToken ? <ItemChip token={draggedToken} lifted /> : null}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
