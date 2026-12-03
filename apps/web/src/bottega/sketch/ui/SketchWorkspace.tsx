/**
 * [INPUT]: The host's localized labels, initial attachment and save callback.
 * [OUTPUT]: One accessible drawing dialog with dirty-close protection and retryable saves.
 * [POS]: The same editor runs in the Web client, Electron and both native WebViews.
 * [PROTOCOL]: Update this header when making changes.
 */
import styles from "./sketch.module.css";
import { useSketchState } from "../platform";
import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import type { SketchLabels } from "@t3tools/shared/bottega/sketch-labels";
import { createDocument, type SketchDocument } from "../model/document";
import { SketchEditor } from "../editor/state";
import { SketchKeyboard } from "../editor/keyboard";
import { drawingFile, readDrawing } from "../host/drawingFile";
import { SketchTranslation, translateSketch, sketchErrorMessage } from "../platform";
import SketchEditorContent from "./content";

export interface WorkspaceProps {
  labels: SketchLabels;
  read: (() => Promise<Blob>) | null;
  save(file: File): Promise<void>;
  close(): void;
}

type EditorHandle = { requestClose(): void };

export default function SketchWorkspace(props: WorkspaceProps) {
  const { read } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const handle = useRef<EditorHandle>(null);
  const requestClose = () => {
    if (handle.current) handle.current.requestClose();
    else props.close();
  };
  const nativeBack = useEffectEvent(requestClose);
  const [empty] = useState(() => createDocument());
  const [document, setDocument] = useState<SketchDocument | null>(props.read ? null : empty);
  const [failed, setFailed] = useState(false);
  const t = translateSketch(props.labels);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches and validates the draft or signed queued attachment opened by the host
  useEffect(() => {
    let active = true;
    if (read)
      void read()
        .then(readDrawing)
        .then(
          (drawing) => {
            if (active) setDocument(drawing);
          },
          () => {
            if (active) setFailed(true);
          },
        );
    return () => {
      active = false;
    };
  }, [read]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the native dialog owns focus trapping and Android Back delegates to its editor
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const close = () => nativeBack();
    window.addEventListener("bottega-sketch-close", close);
    return () => {
      window.removeEventListener("bottega-sketch-close", close);
      node.close();
    };
  }, []);
  return (
    <SketchTranslation.Provider value={t}>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-label={t("sketch.title")}
        onCancel={(event) => {
          event.preventDefault();
          requestClose();
        }}
        onClick={(event) => {
          if (event.target === dialog.current) requestClose();
        }}
      >
        {document ? (
          <Editor {...props} document={document} ref={handle} />
        ) : (
          <div className={styles.preparation} aria-busy={!failed}>
            {failed && <span role="alert">{t("sketch.sourceMissing")}</span>}
            <button type="button" onClick={props.close}>
              {t("common.close")}
            </button>
          </div>
        )}
      </dialog>
    </SketchTranslation.Provider>
  );
}

function Editor({
  document,
  read,
  save,
  close,
  labels,
  ref,
}: WorkspaceProps & { document: SketchDocument; ref: Ref<EditorHandle> }) {
  const [editor] = useState(
    () =>
      new SketchEditor(document, read !== null, close, (error) =>
        sketchErrorMessage(error, translateSketch(labels)),
      ),
  );
  const [keyboard] = useState(() => new SketchKeyboard(editor));
  const view = useSketchState(editor);
  const confirm = useRef<HTMLDialogElement>(null);
  useImperativeHandle(
    ref,
    () => ({
      requestClose() {
        if (!editor.blocked) editor.requestClose();
      },
    }),
    [editor],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- native nested dialog traps focus while the user decides whether to discard
  useLayoutEffect(() => {
    const node = confirm.current!;
    if (view.confirmClose && !node.open) node.showModal();
    else if (!view.confirmClose && node.open) node.close();
  }, [view.confirmClose]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release held keys when the browser loses focus
  useEffect(() => {
    const blur = () => keyboard.cancel();
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, [keyboard]);
  const t = translateSketch(labels);
  return (
    <div
      className={styles.panel}
      data-sketch-panel
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          !editor.confirmClose &&
          !event.nativeEvent.isComposing &&
          !editor.textDraft?.composing
        ) {
          event.preventDefault();
          if (!keyboard.cancel()) editor.escape();
        } else keyboard.down(event.nativeEvent);
        event.stopPropagation();
      }}
      onKeyUp={(event) => {
        keyboard.up(event.nativeEvent);
        event.stopPropagation();
      }}
    >
      <SketchEditorContent
        editor={editor}
        session={{
          attachmentId: read ? document.id : undefined,
          close: close,
          save: async (drawing, image) => save(await drawingFile(drawing, image)),
        }}
      />
      <dialog
        ref={confirm}
        className={styles.discard}
        aria-label={t("sketch.discardTitle")}
        onCancel={(event) => {
          event.preventDefault();
          editor.patch({ confirmClose: false });
        }}
      >
        <h2>{t("sketch.discardTitle")}</h2>
        <div>
          <button type="button" autoFocus onClick={() => editor.patch({ confirmClose: false })}>
            {t("sketch.continueEditing")}
          </button>
          <button type="button" onClick={close}>
            {t("sketch.discardChanges")}
          </button>
        </div>
      </dialog>
    </div>
  );
}
