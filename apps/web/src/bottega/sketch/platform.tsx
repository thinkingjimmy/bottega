/**
 * [INPUT]: Localized control labels and a host-owned save operation.
 * [OUTPUT]: The drawing session and localized editor controls and errors.
 * [POS]: Host boundary shared by the Web dialog and the mobile WebView.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createContext, useContext, useSyncExternalStore } from "react";
import type { SketchLabels } from "@t3tools/shared/bottega/sketch-labels";
import type { SketchEditor } from "./editor/state";
import type { SketchDocument } from "./model/document";
export type SketchSession = {
  attachmentId?: string | undefined;
  save(source: SketchDocument, png: File): Promise<void>;
  close(saved?: boolean): void;
};
export type SketchTranslate = (
  key: keyof SketchLabels,
  detail?: { value?: string; direction?: string },
) => string;
export const SketchTranslation = createContext<SketchTranslate>((key) => key);
export const useSketchTranslation = () => ({ t: useContext(SketchTranslation) });
export const translateSketch =
  (labels: SketchLabels): SketchTranslate =>
  (key, detail) =>
    [labels[key], detail?.value ?? detail?.direction].filter(Boolean).join(" ");
export function sketchErrorMessage(error: unknown, t: SketchTranslate) {
  const names: Record<string, keyof SketchLabels> = {
    SKETCH_SOURCE_MISSING: "sketch.sourceMissing",
    SKETCH_INVALID_SOURCE: "sketch.sourceMissing",
    SKETCH_OWNER_EXPIRED: "sketch.ownerExpired",
    SKETCH_ATTACHMENT_LIMIT: "sketch.attachmentLimit",
    SKETCH_IMAGE_TOO_LARGE: "sketch.imageTooLarge",
    SKETCH_BUDGET: "sketch.budget",
    SKETCH_RESIZE_BUDGET: "sketch.budget",
    SKETCH_ERASE_BUDGET: "sketch.budget",
    SKETCH_WORKER_FAILED: "sketch.workerFailed",
    SKETCH_TEXT_OVERFLOW: "sketch.textOverflow",
  };
  return t(names[error instanceof Error ? error.message : ""] ?? "sketch.error");
}

export function useSketchState(editor: SketchEditor) {
  return useSyncExternalStore(editor.subscribe, editor.snapshot, editor.snapshot);
}
