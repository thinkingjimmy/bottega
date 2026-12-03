/**
 * [INPUT]: The displayed column width, the view's save state, and the shared pointer resize gesture.
 * [OUTPUT]: An accessible separator with live previews and a single commit per completed gesture.
 * [POS]: Handles mouse, touch, and keyboard input at a Base column's trailing edge.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useRef } from "react";
import { useHorizontalResize } from "../../../components/hooks/use-horizontal-resize";
import { clampColumnWidth, maxColumnWidth, minColumnWidth } from "../../../core/model/views";

export function ColumnResizeHandle({
  label,
  width,
  saving,
  preview,
  commit,
}: {
  label: string;
  width: number;
  saving: boolean;
  preview: (width: number | null) => void;
  commit: (width: number) => void;
}) {
  const keyboard = useRef<{ original: number; width: number } | null>(null);
  function finishKeyboard(save: boolean) {
    const draft = keyboard.current;
    if (!draft) return;
    keyboard.current = null;
    preview(null);
    if (save && draft.width !== draft.original) commit(draft.width);
  }
  const pointer = useHorizontalResize({
    enabled: !saving,
    open: true,
    setOpen: () => {},
    direction: 1,
    width,
    minWidth: minColumnWidth,
    maxWidth: maxColumnWidth,
    gesture: {
      snapPoint: null,
      snapDistance: 0,
      onPreview: (layout) => preview(layout.open ? layout.width : minColumnWidth),
      onFinish: (layout) => {
        preview(null);
        if (!layout) return;
        const next = layout.open ? layout.width : minColumnWidth;
        if (next !== width) commit(next);
      },
    },
  });
  return (
    <button
      type="button"
      role="separator"
      className="resize-handle"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={minColumnWidth}
      aria-valuemax={maxColumnWidth}
      aria-valuenow={width}
      aria-disabled={saving || undefined}
      data-active={pointer.active || undefined}
      onPointerDown={pointer.start}
      onPointerMove={pointer.move}
      onPointerUp={pointer.finish}
      onPointerCancel={pointer.finish}
      onLostPointerCapture={pointer.finish}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          finishKeyboard(false);
          return;
        }
        if (saving || pointer.active || (event.key !== "ArrowLeft" && event.key !== "ArrowRight"))
          return;
        event.preventDefault();
        const draft = (keyboard.current ??= { original: width, width });
        draft.width = clampColumnWidth(
          draft.width + (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 16 : 8),
        );
        preview(draft.width);
      }}
      onKeyUp={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") finishKeyboard(true);
      }}
      onBlur={() => finishKeyboard(true)}
    />
  );
}
