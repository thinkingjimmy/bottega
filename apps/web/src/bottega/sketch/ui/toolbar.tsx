/**
 * [INPUT]: Uses Lucide icons, native buttons and sliders, tool labels, and editor state.
 * [OUTPUT]: Provides a close-only leading header, a compact localized tool strip, shapes/history, and an accessible vertical width slider.
 * [POS]: Floating Sketch controls above the canvas; controls consume their own input and never enter exported images.
 * [PROTOCOL]: Update this header when making changes.
 */
import styles from "./sketch.module.css";
import { useSketchState } from "../platform";
import {
  ArrowUpRightIcon,
  CircleIcon,
  DiamondIcon,
  EraserIcon,
  HeartIcon,
  MinusIcon,
  MousePointer2Icon,
  PencilIcon,
  RectangleHorizontalIcon,
  Redo2Icon,
  ShapesIcon,
  StarIcon,
  TriangleIcon,
  TypeIcon,
  Undo2Icon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import type { ComponentProps, KeyboardEvent } from "react";
import { useSketchTranslation as useAppTranslation } from "../platform";
import { type ShapeType } from "../model/document";
import type { SketchEditor } from "../editor/state";
export function SketchButton({
  label,
  icon: Icon,
  ...props
}: ComponentProps<"button"> & { label: string; icon: LucideIcon }) {
  return (
    <button
      type="button"
      {...props}
      aria-label={label}
      data-sketch-hint={label}
      className={[styles.button, props.className].filter(Boolean).join(" ")}
    >
      <Icon aria-hidden />
    </button>
  );
}
const shapeIcons: Record<ShapeType, LucideIcon> = {
  line: MinusIcon,
  arrow: ArrowUpRightIcon,
  rectangle: RectangleHorizontalIcon,
  circle: CircleIcon,
  triangle: TriangleIcon,
  diamond: DiamondIcon,
  star: StarIcon,
  heart: HeartIcon,
};
function moveFocus(event: KeyboardEvent<HTMLElement>, selector: string, columns = 1) {
  const delta =
    event.key === "ArrowRight"
      ? 1
      : event.key === "ArrowLeft"
        ? -1
        : event.key === "ArrowDown"
          ? columns
          : event.key === "ArrowUp"
            ? -columns
            : 0;
  if (!delta) return;
  event.preventDefault();
  event.stopPropagation();
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(selector)].filter(
    (button) => !button.disabled,
  );
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  buttons[(index + delta + buttons.length) % buttons.length]?.focus();
}
export function SketchToolbar({ editor }: { editor: SketchEditor }) {
  const view = useSketchState(editor);
  const { t } = useAppTranslation();
  const shapeLabels: Record<ShapeType, string> = {
    line: t("sketch.shape.line"),
    arrow: t("sketch.shape.arrow"),
    rectangle: t("sketch.shape.rectangle"),
    circle: t("sketch.shape.circle"),
    triangle: t("sketch.shape.triangle"),
    diamond: t("sketch.shape.diamond"),
    star: t("sketch.shape.star"),
    heart: t("sketch.shape.heart"),
  };
  const tools = [
    { tool: "select", icon: MousePointer2Icon, label: t("sketch.select") },
    { tool: "pen", icon: PencilIcon, label: t("sketch.pen") },
    { tool: "text", icon: TypeIcon, label: t("sketch.text") },
    { tool: "shape", icon: ShapesIcon, label: t("sketch.shapeTool") },
    { tool: "eraser", icon: EraserIcon, label: t("sketch.eraser") },
  ] as const;
  return (
    <header className={styles.header}>
      <div className={styles.exit}>
        <SketchButton
          label={t("common.close")}
          icon={XIcon}
          disabled={view.phase === "saving"}
          onClick={() => editor.requestClose()}
        />
      </div>
      <div
        className={styles.tools}
        role="toolbar"
        aria-label={t("sketch.title")}
        onKeyDown={(event) => moveFocus(event, "[data-sketch-tool]")}
      >
        {tools.map(({ tool, icon, label }) => {
          const button = (
            <SketchButton
              data-sketch-tool={tool}
              label={label}
              icon={icon}
              aria-pressed={view.tool === tool}
              tabIndex={view.tool === tool ? 0 : -1}
              disabled={view.blocked}
              className={view.tool === tool ? "bg-foreground/7" : ""}
              onClick={() => {
                if (editor.chooseTool(tool) && tool === "shape") {
                  editor.patch({
                    popover: view.popover === "shape" ? null : "shape",
                  });
                }
              }}
            />
          );
          return tool === "shape" ? (
            <span key={tool} className={styles.shapePicker}>
              {button}
              {view.popover === "shape" && (
                <div
                  className={styles.shapes}
                  role="radiogroup"
                  aria-label={label}
                  onKeyDown={(event) => moveFocus(event, "[data-sketch-shape]", 4)}
                >
                  {view.shapes.map((shape) => (
                    <SketchButton
                      key={shape}
                      data-sketch-shape={shape}
                      label={shapeLabels[shape]}
                      icon={shapeIcons[shape]}
                      role="radio"
                      aria-checked={view.shape === shape}
                      className={view.shape === shape ? "bg-foreground/7" : ""}
                      onClick={() => {
                        editor.patch({ shape, popover: null });
                      }}
                    />
                  ))}
                </div>
              )}
            </span>
          ) : (
            <span key={tool}>{button}</span>
          );
        })}
      </div>
      <div className={styles.history}>
        <SketchButton
          label={t("sketch.undo")}
          icon={Undo2Icon}
          disabled={view.blocked || !view.canUndo || Boolean(view.textDraft)}
          onClick={() => editor.undo()}
        />
        <SketchButton
          label={t("sketch.redo")}
          icon={Redo2Icon}
          disabled={view.blocked || !view.canRedo || Boolean(view.textDraft)}
          onClick={() => editor.undo(true)}
        />
      </div>
    </header>
  );
}
export function SketchWidth({ editor }: { editor: SketchEditor }) {
  const view = useSketchState(editor);
  const { t } = useAppTranslation(),
    eraser = view.tool === "eraser",
    visible = eraser || view.tool === "pen";
  const value = eraser ? view.eraserWidth : view.penWidth,
    min = eraser ? 8 : 1,
    max = eraser ? 96 : 48;
  return (
    <aside className={styles.widthRail} aria-hidden={!visible}>
      {visible && (
        <label className={styles.widthControl}>
          <span className="sr-only">{eraser ? t("sketch.eraserWidth") : t("sketch.penWidth")}</span>
          <span className={styles.widthTrack} />
          <output className={styles.widthValue} aria-hidden="true">
            {value}
          </output>
          <input
            type="range"
            min={min}
            max={max}
            step={1}
            value={value}
            aria-label={eraser ? t("sketch.eraserWidth") : t("sketch.penWidth")}
            aria-valuetext={value + " px"}
            disabled={view.blocked}
            onChange={(event) => {
              editor.patch(
                eraser
                  ? { eraserWidth: Number(event.target.value) }
                  : { penWidth: Number(event.target.value) },
              );
            }}
          />
        </label>
      )}
    </aside>
  );
}
