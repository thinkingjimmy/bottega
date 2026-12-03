/**
 * [INPUT]: Uses browser color input, RGB channels, preset swatches and the current drawing.
 * [OUTPUT]: Provides isolated palette keyboard navigation, localized presets, white-canvas selection rings, a borderless color wheel, RGB validation, and transactional custom color.
 * [POS]: Lazy Sketch color controls; text color remains part of its uncommitted native editing copy.
 * [PROTOCOL]: Update this header when making changes.
 */
import styles from "./sketch.module.css";
import { useSketchState } from "../platform";
import { useEffect, useState } from "react";
import { PipetteIcon } from "lucide-react";
import { useSketchTranslation as useAppTranslation } from "../platform";
import type { SketchEditor } from "../editor/state";
function RgbChannel({
  index,
  editor,
  label,
}: {
  index: number;
  editor: SketchEditor;
  label: string;
}) {
  const view = useSketchState(editor);
  const current = parseInt(view.color.slice(1 + index * 2, 3 + index * 2), 16);
  const [draft, setDraft] = useState({
    baseline: current,
    value: String(current),
  });
  const value = draft.baseline === current ? draft.value : String(current);
  const setValue = (value: string) => setDraft({ baseline: current, value });
  const commit = () => {
    if (!/^\d{1,3}$/.test(value) || Number(value) > 255) {
      setValue(String(current));
      return;
    }
    const start = 1 + index * 2;
    editor.setColor(
      view.color.slice(0, start) +
        Number(value).toString(16).padStart(2, "0") +
        view.color.slice(start + 2),
    );
  };
  return (
    <label className="flex min-w-0 flex-1 flex-col items-center gap-1 text-xs text-muted-foreground">
      {["R", "G", "B"][index]}
      <input
        aria-label={label}
        inputMode="numeric"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            commit();
          }
        }}
        className="h-11 w-full rounded-lg border bg-background px-1 text-center text-base text-foreground tabular-nums outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
      />
    </label>
  );
}
export function SketchColors({ editor }: { editor: SketchEditor }) {
  const view = useSketchState(editor);
  const { t } = useAppTranslation();
  const visible =
    view.tool !== "eraser" &&
    (view.tool !== "select" || view.hasSelection || Boolean(view.textDraft));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- finish the color gesture if the pointer is released outside the picker
  useEffect(() => {
    const finish = () => editor.finishColor();
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, [editor]);
  if (!visible) return <div className={styles.colors} />;
  return (
    <div
      className={styles.colors}
      role="toolbar"
      aria-label={t("sketch.customColor")}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        event.stopPropagation();
        const buttons = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-sketch-color]"),
        ];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[
          (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length
        ]?.focus();
      }}
    >
      <div className={styles.swatches}>
        <button
          type="button"
          className={styles.swatch}
          data-sketch-color="custom"
          aria-label={t("sketch.customColor")}
          disabled={view.blocked}
          onClick={() => {
            editor.finishColor();
            editor.patch({ popover: view.popover === "color" ? null : "color" });
          }}
        >
          <span
            style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
          />
        </button>
        {view.palette.map((color) => (
          <button
            type="button"
            className={styles.swatch}
            key={color}
            data-sketch-color={color}
            aria-label={t("sketch.color", { value: color })}
            aria-pressed={view.color === color}
            disabled={view.blocked}
            onClick={() => editor.setColor(color)}
          >
            <span style={{ backgroundColor: color }} />
          </button>
        ))}
      </div>
      {view.popover === "color" && (
        <div className={styles.colorPopup}>
          <input
            type="color"
            aria-label={t("sketch.customColor")}
            value={view.color}
            onPointerDown={() => editor.beginColor()}
            onChange={(event) => editor.setColor(event.target.value.toUpperCase())}
          />
          <div className="flex gap-2">
            <RgbChannel index={0} editor={editor} label={t("sketch.red")} />
            <RgbChannel index={1} editor={editor} label={t("sketch.green")} />
            <RgbChannel index={2} editor={editor} label={t("sketch.blue")} />
          </div>
          <button
            type="button"
            className="min-h-11 w-full"
            onClick={() => {
              editor.finishColor();
              editor.patch({ dropper: true, popover: null });
            }}
          >
            <PipetteIcon className="size-4" />
            {t("sketch.sampleColor")}
          </button>
        </div>
      )}
    </div>
  );
}
