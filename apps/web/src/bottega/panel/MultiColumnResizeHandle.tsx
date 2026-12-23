/**
 * [INPUT]: Gap index, ordered column IDs, current column fractions, container getter, and commit/reset callbacks.
 * [OUTPUT]: MultiColumnResizeHandle placed directly in each 6px grid gutter track between adjacent multi-column cards.
 * [POS]: Lets users drag any inter-column gap (or use keyboard arrows / double-click reset) to resize adjacent columns smoothly at 60fps.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react";
import { useState, type KeyboardEvent } from "react";

import { useResizeDrag } from "~/hooks/useResizeDrag";
import { cn } from "~/lib/utils";

import {
  buildMultiColumnGridTemplateColumns,
  computeAdjacentMultiColumnBounds,
  computeMultiColumnContentWidth,
  MULTI_COLUMN_KEYBOARD_STEP_PX,
  multiColumnGutterGridColumn,
  resizeAdjacentMultiColumns,
} from "./multiColumnResize.logic";

function readContainerContentWidth(container: HTMLDivElement, columnCount: number): number {
  const style = getComputedStyle(container);
  return computeMultiColumnContentWidth(
    {
      clientWidth: container.clientWidth,
      paddingLeft: Number.parseFloat(style.paddingLeft) || 0,
      paddingRight: Number.parseFloat(style.paddingRight) || 0,
    },
    columnCount,
  );
}

export function MultiColumnResizeHandle(props: {
  readonly gapIndex: number;
  readonly columnIds: readonly string[];
  readonly fractions: readonly number[];
  readonly onCommitWeights: (nextWeights: Readonly<Record<string, number>>) => void;
  readonly onResetWeights: () => void;
}) {
  const gt = useGT();
  const [resizing, setResizing] = useState(false);

  const { ref: handleRef, ...drag } = useResizeDrag<HTMLDivElement>((event) => {
    const container = event.currentTarget.parentElement;
    if (!(container instanceof HTMLDivElement)) return null;
    const columnIds = [...props.columnIds];
    const startFractions = [...props.fractions];
    const gapIndex = props.gapIndex;
    if (gapIndex < 0 || gapIndex >= columnIds.length - 1) return null;
    const totalContentWidth = readContainerContentWidth(container, columnIds.length);
    if (totalContentWidth <= 0) return null;

    const leftStartPx = startFractions[gapIndex]! * totalContentWidth;
    const rightStartPx = startFractions[gapIndex + 1]! * totalContentWidth;
    const { minLeftPx, maxLeftPx } = computeAdjacentMultiColumnBounds(leftStartPx, rightStartPx);
    let latestWeights: Record<string, number> | null = null;

    container.dataset.multiColumnResizing = "true";
    setResizing(true);

    return {
      width: leftStartPx,
      edge: "right",
      bounds: { min: minLeftPx, max: maxLeftPx },
      resize(nextLeftPx) {
        const result = resizeAdjacentMultiColumns({
          columnIds,
          startFractions,
          gapIndex,
          deltaPx: nextLeftPx - leftStartPx,
          totalContentWidth,
        });
        latestWeights = result.nextWeights;
        container.style.gridTemplateColumns = buildMultiColumnGridTemplateColumns(result.fractions);
        return nextLeftPx;
      },
      finish(_finalWidth, moved) {
        if (moved && latestWeights !== null) {
          props.onCommitWeights(latestWeights);
        }
      },
      cleanup(committed) {
        delete container.dataset.multiColumnResizing;
        setResizing(false);
        if (!committed) {
          container.style.gridTemplateColumns = buildMultiColumnGridTemplateColumns(startFractions);
        }
      },
    };
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const container = event.currentTarget.parentElement;
    if (!(container instanceof HTMLDivElement)) return;
    const totalContentWidth = readContainerContentWidth(container, props.columnIds.length);
    if (totalContentWidth <= 0) return;
    event.preventDefault();
    const step = (event.shiftKey ? 2 : 1) * MULTI_COLUMN_KEYBOARD_STEP_PX;
    const deltaPx = event.key === "ArrowLeft" ? -step : step;
    const result = resizeAdjacentMultiColumns({
      columnIds: props.columnIds,
      startFractions: props.fractions,
      gapIndex: props.gapIndex,
      deltaPx,
      totalContentWidth,
    });
    props.onCommitWeights(result.nextWeights);
  };

  const leftPercent = Math.round((props.fractions[props.gapIndex] ?? 0.5) * 100);

  return (
    <div
      ref={handleRef}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={gt`Resize`}
      aria-valuenow={leftPercent}
      aria-valuemin={10}
      aria-valuemax={90}
      data-multi-column-resize-handle={props.gapIndex}
      data-resizing={resizing ? "true" : undefined}
      style={{
        gridRow: 2,
        gridColumn: multiColumnGutterGridColumn(props.gapIndex),
      }}
      className={cn(
        "relative z-30 h-full w-full cursor-col-resize touch-none select-none outline-none",
        "[[data-multi-column-transitioning=true]_&]:pointer-events-none [[data-multi-column-transitioning=true]_&]:opacity-0",
        "before:absolute before:inset-y-0 before:-inset-x-[3px] before:content-['']",
        "after:pointer-events-none after:absolute after:inset-y-4 after:left-1/2 after:w-[2px] after:-translate-x-1/2 after:rounded-full after:bg-transparent after:transition-colors after:duration-150",
        "hover:after:bg-sidebar-border focus-visible:after:bg-primary/60 data-[resizing=true]:after:bg-primary/60",
      )}
      onPointerDown={drag.onPointerDown}
      onPointerMove={drag.onPointerMove}
      onPointerUp={drag.onPointerUp}
      onPointerCancel={drag.onPointerCancel}
      onLostPointerCapture={drag.onLostPointerCapture}
      onDoubleClick={props.onResetWeights}
      onKeyDown={handleKeyDown}
    />
  );
}
