/**
 * [INPUT]: Sidebar row layout state, @dnd-kit/core pointer sensor, menu and button primitives, and the selected organization.
 * [OUTPUT]: SidebarRowLanesEditor — Two or three editable lines with click, drag and keyboard controls.
 * [POS]: Custom template editor inside apps/web/src/bottega/settings/sidebar/SidebarAppearanceSection.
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
import { useGT, useMessages } from "gt-react";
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
  SmartphoneIcon,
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
  type SidebarRowItemForm,
  type SidebarRowItemId,
  type SidebarRowLayout,
  type SidebarRowLine,
  type SidebarRowVisibleLine,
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
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "~/components/ui/menu";
import { editableLines, sidebarFieldLabel, isFolderField } from "./sidebarRowPresets";
import { cn } from "~/lib/utils";

const INSERTION_MARK_CLASS_NAME = "-mx-[4px] h-5 w-0.5 shrink-0 rounded-full bg-primary";

const ITEM_ICONS: Record<Exclude<SidebarRowItemId, "spacer">, typeof TypeIcon> = {
  title: TypeIcon,
  projectIcon: SquareDashedIcon,
  projectName: FolderIcon,
  environment: LaptopIcon,
  branch: GitBranchIcon,
  terminals: TerminalIcon,
  devices: SmartphoneIcon,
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
  return (id: SidebarRowItemId) => m(sidebarFieldLabel(id));
}

function useFormLabel() {
  const gt = useGT();
  return (form: SidebarRowItemForm) =>
    form === "compact"
      ? gt`Icon only`
      : form === "wide"
        ? gt`Icon and name`
        : form === "truncate"
          ? gt({ context: "thread title stays on one line" })`One line`
          : gt({ context: "thread title may wrap" })`Wrap to two lines`;
}

function FieldChip({
  layout,
  token,
  line,
  dragging,
  folders,
  onChangeLayout,
  onKeyMove,
  add,
  addLabel,
}: {
  readonly layout: SidebarRowLayout;
  readonly token: SidebarRowToken;
  readonly line: SidebarRowLine;
  readonly dragging: boolean;
  readonly folders: boolean;
  readonly onChangeLayout: (next: SidebarRowLayout) => void;
  readonly onKeyMove: (key: string, event: ReactKeyboardEvent) => void;
  readonly add: () => void;
  readonly addLabel: string;
}) {
  const label = useItemLabel();
  const name = label(token.id);
  const gt = useGT();
  const formLabel = useFormLabel();
  const fixed = folders && (token.id === "title" || token.id === "time");
  const { attributes, listeners, setNodeRef } = useDraggable({ id: token.key, disabled: fixed });
  const hidden = line === "hidden";
  const draggable = fixed
    ? {}
    : {
        ...attributes,
        ...listeners,
        onKeyDown: (e: ReactKeyboardEvent) => onKeyMove(token.key, e),
      };
  const Icon = token.id === "spacer" ? null : ITEM_ICONS[token.id];
  const common = { ref: setNodeRef, "data-layout-key": token.key, "data-layout-item-line": line };
  if (fixed && token.id === "time")
    return (
      <span
        {...common}
        className="ms-auto flex items-center gap-1 px-1 text-xs text-muted-foreground"
      >
        <ClockIcon aria-hidden className="size-3.5" />
        {name}
      </span>
    );
  if (hidden)
    return (
      <button
        type="button"
        {...common}
        {...draggable}
        aria-label={addLabel}
        onClick={add}
        className={cn(
          "flex min-h-8 cursor-pointer touch-none items-center gap-1 rounded-md bg-muted/60 px-2 text-xs hover:bg-muted",
          dragging && "opacity-40",
        )}
      >
        <PlusIcon aria-hidden className="size-3.5 text-muted-foreground" />
        {name}
      </button>
    );
  return (
    <span
      className={cn(
        "inline-flex h-8 max-w-full items-center rounded-md border border-border bg-background text-xs",
        dragging && "opacity-40",
        !Icon && "min-w-20 flex-1 border-dashed bg-transparent",
      )}
    >
      {!fixed ? (
        <button
          type="button"
          {...common}
          {...draggable}
          aria-label={gt`Move ${{ item: name }}`}
          className="flex h-full min-w-0 flex-1 cursor-grab touch-none items-center justify-center gap-1 rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing"
        >
          <GripVerticalIcon className="size-3 shrink-0 text-muted-foreground/60" />
          <span className="truncate">{name}</span>
        </button>
      ) : null}
      <Menu>
        <MenuTrigger
          render={
            <button
              type="button"
              {...(fixed ? common : {})}
              className="flex h-full cursor-pointer items-center gap-1 rounded px-1.5 text-muted-foreground hover:bg-muted"
              aria-label={gt`Edit ${{ item: name }}`}
            />
          }
        >
          {fixed ? <span className="text-foreground">{name}</span> : null}
          <ChevronDownIcon className="size-3" aria-hidden />
        </MenuTrigger>
        <MenuPopup align="start">
          {token.form ? (
            <MenuGroup>
              <MenuGroupLabel>{gt`Show ${{ item: name }} as`}</MenuGroupLabel>
              <MenuRadioGroup
                value={token.form}
                onValueChange={(form: SidebarRowItemForm) =>
                  onChangeLayout(setSidebarRowTokenForm(layout, token.key, form))
                }
              >
                {sidebarRowItemForms(token.id).map((form) => (
                  <MenuRadioItem key={form} value={form} closeOnClick>
                    <span className="flex-1">{formLabel(form)}</span>
                    <MenuRadioItemIndicator />
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuGroup>
          ) : null}
          {!fixed
            ? editableLines(folders).map((target, i) =>
                target === line ? null : (
                  <MenuItem
                    key={target}
                    onClick={() =>
                      onChangeLayout(
                        moveSidebarRowToken(layout, token.key, target, layout[target].length),
                      )
                    }
                  >
                    {i === 0
                      ? gt`Move to first line`
                      : i === 1
                        ? gt`Move to second line`
                        : gt`Move to third line`}
                  </MenuItem>
                ),
              )
            : null}
          {token.id !== "title" ? (
            <MenuItem
              onClick={() => onChangeLayout(moveSidebarRowToken(layout, token.key, "hidden", 0))}
            >{gt`Remove`}</MenuItem>
          ) : null}
        </MenuPopup>
      </Menu>
    </span>
  );
}
export function SidebarRowLanesEditor({
  layout,
  onChangeLayout,
  sensorRef,
  boringSidebarEnabled,
}: {
  readonly layout: SidebarRowLayout;
  readonly onChangeLayout: (next: SidebarRowLayout) => void;
  readonly sensorRef: RefObject<SidebarPointerSensor | null>;
  readonly boringSidebarEnabled: boolean;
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

  const visible = editableLines(boringSidebarEnabled);
  const lines: readonly SidebarRowLine[] = [...visible, "hidden"];
  const [targetLine, setTargetLine] = useState<SidebarRowVisibleLine>(
    boringSidebarEnabled
      ? "bottom"
      : layout.middle.some((token) => token.id === "title")
        ? "bottom"
        : "middle",
  );
  const available = layout.hidden.filter((token) => !boringSidebarEnabled || isFolderField(token));
  const lineLabels = {
    top: gt`First line`,
    middle: gt`Second line`,
    bottom: boringSidebarEnabled ? gt`Second line` : gt`Third line`,
    hidden: gt`Available fields`,
  };
  const add = (line: SidebarRowVisibleLine, key: string) => {
    const index = layout[line].length - (boringSidebarEnabled && line === "top" ? 1 : 0);
    setTargetLine(line);
    onChangeLayout(
      key === "spacer"
        ? insertSidebarRowSpacer(layout, line, index).layout
        : moveSidebarRowToken(layout, key, line, index),
    );
  };
  const addLabel = (item: string) =>
    targetLine === "top"
      ? gt`Add ${{ item }} to first line`
      : targetLine === "middle" || boringSidebarEnabled
        ? gt`Add ${{ item }} to second line`
        : gt`Add ${{ item }} to third line`;
  const moveWithKey = (key: string, event: ReactKeyboardEvent) => {
    const found = findSidebarRowToken(layout, key);
    if (!found) return;
    const lineIndex = lines.indexOf(found.line);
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
                const line = lines[lineIndex + (event.key === "ArrowUp" ? -1 : 1)];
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
      setAnnouncement(gt`Removed ${{ item }}.`);
    } else {
      const moved = findSidebarRowToken(next, key)!;
      focusKeyRef.current =
        resolveSidebarRowLayout(storedSidebarRowLayout(next))[moved.line][moved.index]?.key ?? key;
      setAnnouncement(
        gt`${{ item }} moved to ${{ line: lineLabels[target.line] }}, position ${{ position: moved.index + 1 }} of ${{ count: next[target.line].length }}.`,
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
          draggable: gt`Use the arrow keys to move this item: left and right within its line, up and down to another line.`,
        },
        announcements: {
          onDragStart: ({ active }) =>
            gt`Picked up ${{ item: label(tokenIdOf(layout, active.id)) }}.`,
          onDragOver: () => undefined,
          onDragMove: () => undefined,
          onDragEnd: ({ active }) =>
            dragRef.current?.target
              ? gt`Dropped ${{ item: label(tokenIdOf(layout, active.id)) }}.`
              : gt`Put ${{ item: label(tokenIdOf(layout, active.id)) }} back.`,
          onDragCancel: ({ active }) =>
            gt`Put ${{ item: label(tokenIdOf(layout, active.id)) }} back.`,
        },
      }}
      onDragStart={handleDragStart}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
      onDragCancel={endDrag}
    >
      <div ref={rootRef} className="flex flex-col gap-4">
        <div aria-live="polite" className="sr-only">
          {announcement}
        </div>

        {boringSidebarEnabled ? (
          <p className="text-xs text-muted-foreground">{gt`The folder shows the project. Title and status stay on the first line.`}</p>
        ) : null}
        {lines.map((line) => {
          const isHidden = line === "hidden";
          const tokens = isHidden ? available : layout[line];
          const index = drag?.target?.line === line ? drag.target.index : null;
          const marker = <span aria-hidden key="insert" className={INSERTION_MARK_CLASS_NAME} />;
          const nodes: ReactNode[] = [];
          let position = 0;
          for (const token of tokens) {
            if (token.key !== drag?.key && index === position) nodes.push(marker);
            if (token.key !== drag?.key) position++;
            nodes.push(
              <FieldChip
                key={token.key}
                layout={layout}
                line={line}
                folders={boringSidebarEnabled}
                token={token}
                dragging={drag?.key === token.key}
                add={() => add(targetLine, token.key)}
                addLabel={addLabel(label(token.id))}
                onChangeLayout={onChangeLayout}
                onKeyMove={moveWithKey}
              />,
            );
          }
          if (position === index) nodes.push(marker);
          return (
            <div key={line} className="space-y-1.5">
              <div className="flex min-h-6 items-center justify-between gap-2 text-xs font-medium">
                {isHidden ? (
                  <span>{lineLabels.hidden}</span>
                ) : (
                  <button
                    type="button"
                    aria-pressed={targetLine === line}
                    onClick={() => setTargetLine(line)}
                    className="cursor-pointer text-muted-foreground aria-pressed:text-foreground"
                  >
                    {lineLabels[line]}
                  </button>
                )}
                {isHidden ? (
                  <span className="font-normal text-muted-foreground">
                    {targetLine === "top"
                      ? gt`Click to add to the first line`
                      : targetLine === "middle" || boringSidebarEnabled
                        ? gt`Click to add to the second line`
                        : gt`Click to add to the third line`}
                  </span>
                ) : (
                  <Menu>
                    <MenuTrigger
                      render={
                        <Button
                          variant="ghost-muted"
                          size="xs"
                          aria-label={gt`Add to ${{ line: lineLabels[line] }}`}
                        />
                      }
                    >
                      <PlusIcon aria-hidden />
                      {gt`Add`}
                    </MenuTrigger>
                    <MenuPopup align="end">
                      {available.map((token) => {
                        const Icon = token.id === "spacer" ? PlusIcon : ITEM_ICONS[token.id];
                        return (
                          <MenuItem key={token.key} onClick={() => add(line, token.key)}>
                            <Icon />
                            {label(token.id)}
                          </MenuItem>
                        );
                      })}
                      <MenuItem onClick={() => add(line, "spacer")}>
                        <PlusIcon />
                        {label("spacer")}
                      </MenuItem>
                    </MenuPopup>
                  </Menu>
                )}
              </div>
              <div
                data-layout-line={line}
                onPointerDown={() => {
                  if (!isHidden) setTargetLine(line);
                }}
                className={cn(
                  "flex min-h-8 flex-wrap items-center gap-1.5 rounded-lg",
                  !isHidden && "min-h-12 bg-muted/50 p-2",
                  index !== null && "ring-1 ring-inset ring-foreground/25",
                )}
              >
                {nodes}
                {isHidden ? (
                  <Button size="sm" variant="secondary" onClick={() => add(targetLine, "spacer")}>
                    <PlusIcon />
                    {label("spacer")}
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      {createPortal(
        <DragOverlay className="pointer-events-none" dropAnimation={null} zIndex={100}>
          {draggedToken ? (
            <div className="rounded-md border border-border bg-background px-2 py-1.5 text-xs shadow-md">
              {label(draggedToken.id)}
            </div>
          ) : null}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
