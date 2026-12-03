/**
 * [INPUT]: Depends on the retained editor/session, Sketch controls and canvas, and atomic PNG/source transactions.
 * [OUTPUT]: Provides SketchContentProps and full-size drawing content with floating controls, canvas focus, version-checked publication and quiescent, awaitable close retry.
 * [POS]: Lazy drawing boundary inside the persistent dialog; Canvas and color controls stay outside startup JS.
 * [PROTOCOL]: Update this header when making changes.
 */
import styles from "./sketch.module.css";
import { useSketchState } from "../platform";
import { useLayoutEffect, useRef } from "react";
import { CheckIcon, LoaderCircleIcon, Trash2Icon } from "lucide-react";
import { useSketchTranslation as useAppTranslation } from "../platform";

import type { SketchSession } from "../platform";
import type { SketchEditor } from "../editor/state";
import { SketchSurface } from "../editor/surface";
import { SketchButton, SketchToolbar, SketchWidth } from "./toolbar";
import { SketchColors } from "./color-panel";
import { exportPng } from "../render/export";

export type SketchContentProps = {
  editor: SketchEditor;
  session: SketchSession;
};

export default function SketchEditorContent({ editor, session }: SketchContentProps) {
  const view = useSketchState(editor);
  const { t } = useAppTranslation();
  const layout = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- give keyboard shortcuts to the mounted canvas
  useLayoutEffect(() => {
    layout.current
      ?.querySelector<HTMLElement>("[data-sketch-canvas]")
      ?.focus({ preventScroll: true });
  }, []);
  const save = async () => {
    if (editor.blocked || editor.textDraft?.composing || !editor.finishText()) return;
    editor.finishColor();
    if (editor.committed || (!editor.history.dirty && session.attachmentId)) {
      editor.patch({ phase: "saving", error: "" });
      try {
        await session.close(true);
      } catch (error) {
        editor.patch({ phase: "idle" });
        editor.report(error);
      }
      return;
    }
    if (!editor.document.elements.length) return;
    try {
      editor.patch({ phase: "saving", error: "" });
      const source = editor.document,
        png = await exportPng(source);
      await session.save(source, png);
      editor.markSaved();
      await session.close(true);
    } catch (error) {
      editor.patch({ phase: "idle" });
      editor.report(error);
    }
  };
  return (
    <div ref={layout} className={styles.layout}>
      <SketchToolbar editor={editor} />
      <div className={styles.paper}>
        <SketchSurface editor={editor} />
        <SketchWidth editor={editor} />
      </div>
      <footer className={styles.footer}>
        <SketchColors editor={editor} />
        <div className={styles.actions}>
          {view.hasSelection && (
            <SketchButton
              label={t("sketch.delete")}
              icon={Trash2Icon}
              disabled={view.blocked}
              onClick={() => editor.removeSelected()}
            />
          )}
          <SketchButton
            data-sketch-done
            label={view.phase === "saving" ? t("sketch.processing") : t("sketch.done")}
            icon={view.phase === "saving" ? LoaderCircleIcon : CheckIcon}
            disabled={!view.canSave}
            onClick={() => void save()}
            className={styles.done}
          />
        </div>
      </footer>
      <div className={styles.notice} role="status" aria-live="polite">
        {view.error ? (
          <span className="text-destructive">{view.error}</span>
        ) : view.phase === "awaiting-final" ? (
          t("sketch.busyErasing")
        ) : view.trimmed ? (
          t("sketch.historyTrimmed")
        ) : null}
      </div>
    </div>
  );
}
