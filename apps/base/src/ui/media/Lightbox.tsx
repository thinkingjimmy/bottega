/**
 * [INPUT]: Attachment lists, optional writable row/column context, and host download/back SDK channels.
 * [OUTPUT]: Desktop dark modal and mobile safe-area fullscreen Lightbox with resilient video playback, read-only download, guarded cell-reference removal, and a 5-second undo bar.
 * [POS]: Shared media viewer used by TableView, RecordViews (Gallery), KanbanView, and RowDetails.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Music,
  Paperclip,
  Play,
  Trash2,
  X,
} from "lucide-react";
import type { Attachment, BaseColumn, BaseRow } from "../../core/model/base-values";
import { parseAttachmentCellStrict, saveRowChanges } from "../../data/attachments";
import type { BaseTable } from "../../data/catalog";
import type { CommittedRow } from "../../data/sdk";
import { useBaseText, useWriteErrorText } from "../i18n/translate";
import {
  formatDuration,
  formatFileSize,
  isAudioAttachment,
  isImageAttachment,
  isVideoAttachment,
} from "./coverAttachment";
import { downloadAttachment } from "./download";
import { hostSdk, resolveFileUrl, subscribeFileAccess, subscribePermissions } from "./hostMedia";
import { ResilientVideo } from "./ResilientVideo";
import { useVideoFrame } from "./videoFrameCache";
import "./media.css";

const UNDO_TIMEOUT_MS = 5_000;
const INFO_TOAST_TIMEOUT_MS = 3_000;
const MAX_AUDIO_RETRY = 2;

export type LightboxRequest = {
  readonly items: readonly Attachment[];
  readonly index: number;
  readonly table?: BaseTable | undefined;
  readonly row?: BaseRow | undefined;
  readonly column?: BaseColumn | undefined;
  readonly canRemove?: boolean | undefined;
};

type LightboxSession = {
  readonly sessionId: number;
  readonly items: readonly Attachment[];
  readonly index: number;
  readonly table?: BaseTable | undefined;
  readonly row?: BaseRow | undefined;
  readonly column?: BaseColumn | undefined;
  readonly canRemove: boolean;
};

function committedAttachments(
  committed: CommittedRow | undefined,
  columnId: string,
  fallback: readonly Attachment[],
): Attachment[] {
  const cell = committed?.cells[columnId];
  if (!cell) return [...fallback];
  try {
    return parseAttachmentCellStrict(cell.value);
  } catch {
    return [...fallback];
  }
}

function stripEntriesWithKeys(
  items: readonly Attachment[],
): Array<{ key: string; item: Attachment; index: number }> {
  const counts = new Map<string, number>();
  return items.map((item, index) => {
    const occ = (counts.get(item.id) ?? 0) + 1;
    counts.set(item.id, occ);
    return { key: `${item.id}#${occ}`, item, index };
  });
}

type UndoRecord = {
  readonly table: BaseTable;
  readonly row: BaseRow;
  readonly column: BaseColumn;
  readonly item: Attachment;
  readonly index: number;
  readonly busy: boolean;
};

type ToastFeedback = {
  readonly kind: "info" | "error";
  readonly text: string;
};

function applyCommittedToRow(
  row: BaseRow,
  committed: CommittedRow | undefined,
  columnId: string,
  fallbackJson: string,
): BaseRow {
  if (!committed) {
    return {
      ...row,
      values: { ...row.values, [columnId]: fallbackJson },
      snapshot: row.snapshot.map((part) =>
        part.column === columnId ? { ...part, storage: "text", value: fallbackJson } : part,
      ),
    };
  }
  const committedByCol = new Map(committed.key.map((part) => [part.column, part]));
  const orderedKey =
    row.key && row.key.every((part) => committedByCol.has(part.column))
      ? row.key.map((part) => {
          const updated = committedByCol.get(part.column)!;
          return { column: updated.column, storage: updated.storage, value: updated.value };
        })
      : committed.key.map((part) => ({
          column: part.column,
          storage: part.storage,
          value: part.value,
        }));
  const committedCell = committed.cells[columnId];
  const nextValue = committedCell ? committedCell.value : fallbackJson;
  const nextStorage = committedCell ? committedCell.storage : "text";
  return {
    ...row,
    id: JSON.stringify(orderedKey),
    key: orderedKey,
    recordRevision: committed.recordRevision,
    values: { ...row.values, [columnId]: nextValue },
    snapshot: row.snapshot.map((part) =>
      part.column === columnId ? { ...part, storage: nextStorage, value: nextValue } : part,
    ),
  };
}

function LightboxImageStage({ attachment }: { attachment: Attachment }) {
  const signedUrl = useSyncExternalStore(subscribeFileAccess, () => resolveFileUrl(attachment.id));
  return <img className="lb-image" src={signedUrl} alt={attachment.name} />;
}

function LightboxAudioStage({ attachment }: { attachment: Attachment }) {
  const [srcState, setSrcState] = useState(() => ({
    url: resolveFileUrl(attachment.id),
    revision: 0,
  }));
  const audioRef = useRef<HTMLAudioElement>(null);
  const retriesRef = useRef(0);

  useEffect(() => {
    if (srcState.revision > 0) {
      audioRef.current?.load();
    }
  }, [srcState]);

  function handleAudioError() {
    if (retriesRef.current >= MAX_AUDIO_RETRY) return;
    retriesRef.current += 1;
    const assets = hostSdk()?.assets;
    void Promise.resolve(assets?.renew?.())
      .catch(() => {})
      .then(() => {
        setSrcState((previous) => ({
          url: resolveFileUrl(attachment.id),
          revision: previous.revision + 1,
        }));
      });
  }

  return (
    <div className="lb-audio-card">
      <Music size={32} aria-hidden />
      <p className="lb-card-name">{attachment.name}</p>
      <p className="lb-card-meta">{formatFileSize(attachment.size)}</p>
      <audio
        ref={audioRef}
        src={srcState.url}
        controls
        preload="metadata"
        aria-label={attachment.name}
        onPlaying={() => {
          retriesRef.current = 0;
        }}
        onError={handleAudioError}
      />
    </div>
  );
}

function LightboxStripThumb({
  attachment,
  active,
  onSelect,
}: {
  attachment: Attachment;
  active: boolean;
  onSelect: () => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const imageUrl = useSyncExternalStore(subscribeFileAccess, () =>
    isImageAttachment(attachment) ? resolveFileUrl(attachment.id) : undefined,
  );
  const videoFrame = useVideoFrame(
    isVideoAttachment(attachment) ? attachment : undefined,
    buttonRef,
  );

  useEffect(() => {
    if (active) {
      buttonRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [active]);

  return (
    <button
      ref={buttonRef}
      type="button"
      className="lb-strip-item"
      data-active={active ? "true" : undefined}
      aria-current={active ? "true" : undefined}
      aria-label={attachment.name}
      onClick={onSelect}
    >
      {isImageAttachment(attachment) && imageUrl ? (
        <img src={imageUrl} alt="" />
      ) : isVideoAttachment(attachment) ? (
        videoFrame?.status === "ready" ? (
          <>
            <img src={videoFrame.url} alt="" />
            <Play size={14} aria-hidden className="absolute" />
          </>
        ) : (
          <Film size={16} aria-hidden />
        )
      ) : isAudioAttachment(attachment) ? (
        <Music size={16} aria-hidden />
      ) : (
        <Paperclip size={16} aria-hidden />
      )}
    </button>
  );
}

function LightboxToastStack({
  undo,
  feedback,
  inLightbox,
  mobile,
  onUndo,
}: {
  undo: UndoRecord | null;
  feedback: ToastFeedback | null;
  inLightbox: boolean;
  mobile: boolean;
  onUndo: () => void;
}) {
  const t = useBaseText();
  if (!undo && !feedback) return null;
  return (
    <div
      className="lb-toast-stack"
      data-lightbox-undo=""
      data-in-lightbox={inLightbox ? "true" : undefined}
      data-mobile={mobile ? "true" : undefined}
    >
      {undo ? (
        <div className="lb-toast" role="status">
          <span>{t("attachmentRemoved", { name: undo.item.name })}</span>
          <button type="button" className="lb-toast-undo" disabled={undo.busy} onClick={onUndo}>
            {t("undo")}
          </button>
        </div>
      ) : null}
      {feedback ? (
        <div
          className="lb-toast"
          data-kind={feedback.kind}
          role={feedback.kind === "error" ? "alert" : "status"}
        >
          <span>{feedback.text}</span>
        </div>
      ) : null}
    </div>
  );
}

export function useMediaLightbox({
  refresh,
  mobile = false,
  writable = true,
}: {
  refresh?: (() => Promise<number>) | undefined;
  mobile?: boolean | undefined;
  writable?: boolean | undefined;
} = {}) {
  const t = useBaseText();
  const writeErrorText = useWriteErrorText();
  const [session, setSession] = useState<LightboxSession | null>(null);
  const [undo, setUndo] = useState<UndoRecord | null>(null);
  const [feedback, setFeedback] = useState<ToastFeedback | null>(null);
  const [removing, setRemoving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [videoDuration, setVideoDuration] = useState<{ id: string; seconds: number }>();
  const [permissionWritable, setPermissionWritable] = useState(
    () => hostSdk()?.context?.canWrite ?? true,
  );

  const nextSessionIdRef = useRef(0);
  const undoTimerRef = useRef<number | undefined>(undefined);
  const feedbackTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return subscribePermissions((canWrite) => {
      setPermissionWritable(canWrite);
    });
  }, []);

  const effectiveWritable = writable && permissionWritable;

  const clearUndoTimer = () => {
    if (undoTimerRef.current !== undefined) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = undefined;
    }
  };

  const clearFeedbackTimer = () => {
    if (feedbackTimerRef.current !== undefined) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = undefined;
    }
  };

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== undefined) {
        window.clearTimeout(undoTimerRef.current);
        undoTimerRef.current = undefined;
      }
      if (feedbackTimerRef.current !== undefined) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = undefined;
      }
    };
  }, []);

  function showFeedback(next: ToastFeedback) {
    clearFeedbackTimer();
    setFeedback(next);
    feedbackTimerRef.current = window.setTimeout(
      () => {
        feedbackTimerRef.current = undefined;
        setFeedback(null);
      },
      next.kind === "error" ? UNDO_TIMEOUT_MS : INFO_TOAST_TIMEOUT_MS,
    );
  }

  function open(request: LightboxRequest) {
    if (!request.items.length) return;
    const clampedIndex = Math.min(Math.max(0, request.index), request.items.length - 1);
    const sessionId = (nextSessionIdRef.current += 1);
    setSession({
      sessionId,
      items: request.items,
      index: clampedIndex,
      table: request.table,
      row: request.row,
      column: request.column,
      canRemove: Boolean(
        request.canRemove &&
        request.table &&
        request.row?.key &&
        request.column &&
        !request.column.generated,
      ),
    });
  }

  function close() {
    setSession(null);
  }

  function selectIndex(index: number) {
    setSession((current) => {
      if (!current || !current.items.length) return current;
      const wrapped =
        ((index % current.items.length) + current.items.length) % current.items.length;
      return { ...current, index: wrapped };
    });
  }

  function handleDownload(item: Attachment) {
    if (downloading) return;
    setDownloading(true);
    void downloadAttachment(item).then((result) => {
      setDownloading(false);
      showFeedback({ kind: result.kind, text: t(result.messageKey) });
    });
  }

  function handleRemove() {
    if (!session || !session.canRemove || !effectiveWritable || removing) return;
    const { sessionId: activeSessionId, table, row, column, items, index } = session;
    const target = items[index];
    if (!table || !row || !column || !target) return;

    const hasDuplicateId = items.filter((entry) => entry.id === target.id).length > 1;
    const fallbackRemaining = items.filter((_, idx) => idx !== index);

    setRemoving(true);
    const savePromise = hasDuplicateId
      ? saveRowChanges({
          table,
          row,
          values: { [column.id]: JSON.stringify(fallbackRemaining) },
          fieldKinds: { [column.id]: "attachment" },
        })
      : saveRowChanges({
          table,
          row,
          attachmentDeltas: { [column.id]: { remove: [target.id] } },
        });
    void savePromise
      .then((saved) => {
        const remaining = committedAttachments(saved.committed, column.id, fallbackRemaining);
        const rowAfterRemove = applyCommittedToRow(
          row,
          saved.committed,
          column.id,
          JSON.stringify(remaining),
        );
        setSession((current) => {
          if (!current || current.sessionId !== activeSessionId) return current;
          if (remaining.length === 0) return null;
          return {
            ...current,
            items: remaining,
            index: Math.min(index, remaining.length - 1),
            row: rowAfterRemove,
          };
        });
        clearUndoTimer();
        setUndo({
          table,
          row: rowAfterRemove,
          column,
          item: target,
          index,
          busy: false,
        });
        undoTimerRef.current = window.setTimeout(() => {
          undoTimerRef.current = undefined;
          setUndo(null);
        }, UNDO_TIMEOUT_MS);
        setRemoving(false);
        void refresh?.();
      })
      .catch((cause: unknown) => {
        setRemoving(false);
        showFeedback({ kind: "error", text: writeErrorText(cause) });
      });
  }

  function handleUndo() {
    if (!undo || undo.busy || !effectiveWritable) return;
    const pending = undo;
    clearUndoTimer();
    setUndo({ ...pending, busy: true });

    let baseItems: Attachment[];
    try {
      baseItems = parseAttachmentCellStrict(pending.row.values[pending.column.id]);
    } catch {
      baseItems = [];
    }
    const insertAt = Math.min(Math.max(0, pending.index), baseItems.length);
    const fallbackRestored = [
      ...baseItems.slice(0, insertAt),
      pending.item,
      ...baseItems.slice(insertAt),
    ];

    void saveRowChanges({
      table: pending.table,
      row: pending.row,
      values: { [pending.column.id]: JSON.stringify(fallbackRestored) },
      fieldKinds: { [pending.column.id]: "attachment" },
    })
      .then((saved) => {
        const restoredItems = committedAttachments(
          saved.committed,
          pending.column.id,
          fallbackRestored,
        );
        const rowAfterRestore = applyCommittedToRow(
          pending.row,
          saved.committed,
          pending.column.id,
          JSON.stringify(restoredItems),
        );
        setUndo(null);
        setSession((current) => {
          if (
            !current ||
            current.table?.name !== pending.table.name ||
            current.column?.id !== pending.column.id ||
            current.row?.id !== pending.row.id
          ) {
            return current;
          }
          const restoredIndex =
            insertAt < restoredItems.length && restoredItems[insertAt]?.id === pending.item.id
              ? insertAt
              : Math.max(
                  0,
                  restoredItems.findIndex((entry) => entry.id === pending.item.id),
                );
          return {
            ...current,
            items: restoredItems,
            index: restoredIndex,
            row: rowAfterRestore,
          };
        });
        showFeedback({ kind: "info", text: t("attachmentRestored", { name: pending.item.name }) });
        void refresh?.();
      })
      .catch((cause: unknown) => {
        setUndo(null);
        showFeedback({ kind: "error", text: writeErrorText(cause) });
      });
  }

  const effectiveSession = session
    ? { ...session, canRemove: Boolean(session.canRemove && effectiveWritable) }
    : null;
  const effectiveUndo = effectiveWritable ? undo : null;

  return {
    open,
    close,
    overlayProps: {
      session: effectiveSession,
      undo: effectiveUndo,
      feedback,
      mobile,
      removing,
      downloading,
      videoDuration,
      onVideoDuration: (id: string, seconds: number) => setVideoDuration({ id, seconds }),
      onClose: close,
      onSelectIndex: selectIndex,
      onDownload: handleDownload,
      onRemove: handleRemove,
      onUndo: handleUndo,
    },
  };
}

export function MediaLightboxOverlay({
  session,
  undo,
  feedback,
  mobile,
  removing,
  downloading,
  videoDuration,
  onVideoDuration,
  onClose,
  onSelectIndex,
  onDownload,
  onRemove,
  onUndo,
}: ReturnType<typeof useMediaLightbox>["overlayProps"]) {
  const t = useBaseText();
  const current = session ? session.items[session.index] : undefined;
  const count = session?.items.length ?? 0;

  useEffect(() => {
    if (!session) return;
    const host = hostSdk();
    const unsubscribeBack =
      typeof host?.on === "function" ? host.on("back", () => onClose()) : undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLMediaElement ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement &&
          (target.isContentEditable || target.closest("video, audio")))
      ) {
        return;
      }
      if (count > 1 && event.key === "ArrowLeft") {
        event.preventDefault();
        onSelectIndex(session.index - 1);
      } else if (count > 1 && event.key === "ArrowRight") {
        event.preventDefault();
        onSelectIndex(session.index + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      unsubscribeBack?.();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [count, onClose, onSelectIndex, session]);

  const durationText =
    current && videoDuration?.id === current.id ? formatDuration(videoDuration.seconds) : undefined;

  return (
    <>
      {session && current ? (
        <DialogPrimitive.Root
          open
          onOpenChange={(open) => {
            if (!open) onClose();
          }}
        >
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="lightbox-backdrop" />
            <DialogPrimitive.Content
              data-slot="lightbox-content"
              className="lightbox-shell"
              data-mobile={mobile ? "true" : undefined}
              aria-describedby={undefined}
              onPointerDownOutside={(event) => {
                const target = event.target;
                if (target instanceof Element && target.closest("[data-lightbox-undo]")) {
                  event.preventDefault();
                }
              }}
            >
              <header className="lb-topbar">
                <div className="lb-meta">
                  <DialogPrimitive.Title className="lb-filename">
                    {current.name}
                  </DialogPrimitive.Title>
                  <div className="lb-sub">
                    {[
                      count > 1 ? `${session.index + 1} / ${count}` : undefined,
                      formatFileSize(current.size),
                      durationText,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <div className="lb-actions">
                  <button
                    type="button"
                    className="lb-btn"
                    aria-label={t("download")}
                    disabled={downloading}
                    onClick={() => onDownload(current)}
                  >
                    <Download size={16} aria-hidden />
                    <span className="lb-btn-text">{t("download")}</span>
                  </button>
                  {session.canRemove ? (
                    <button
                      type="button"
                      className="lb-btn"
                      data-danger="true"
                      aria-label={t("remove")}
                      disabled={removing}
                      onClick={onRemove}
                    >
                      <Trash2 size={16} aria-hidden />
                      <span className="lb-btn-text">{t("remove")}</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="lb-btn"
                    aria-label={t("close")}
                    onClick={onClose}
                  >
                    <X size={18} aria-hidden />
                  </button>
                </div>
              </header>

              <div
                className="lb-stage"
                onClick={(event) => {
                  if (event.target === event.currentTarget) onClose();
                }}
              >
                {count > 1 ? (
                  <button
                    type="button"
                    className="lb-nav-btn prev"
                    aria-label={t("previousAttachment")}
                    onClick={() => onSelectIndex(session.index - 1)}
                  >
                    <ChevronLeft size={20} aria-hidden />
                  </button>
                ) : null}

                <div className="lb-media-frame">
                  {isImageAttachment(current) ? (
                    <LightboxImageStage key={current.id} attachment={current} />
                  ) : isVideoAttachment(current) ? (
                    <ResilientVideo
                      key={current.id}
                      attachment={current}
                      onDuration={(seconds) => onVideoDuration(current.id, seconds)}
                    />
                  ) : isAudioAttachment(current) ? (
                    <LightboxAudioStage key={current.id} attachment={current} />
                  ) : (
                    <div className="lb-file-card">
                      <Paperclip size={30} aria-hidden />
                      <p className="lb-card-name">{current.name}</p>
                      <p className="lb-card-meta">
                        {[current.type, formatFileSize(current.size)].filter(Boolean).join(" · ")}
                      </p>
                      <button
                        type="button"
                        className="lb-btn"
                        disabled={downloading}
                        onClick={() => onDownload(current)}
                      >
                        <Download size={15} aria-hidden />
                        <span>{t("download")}</span>
                      </button>
                    </div>
                  )}
                </div>

                {count > 1 ? (
                  <button
                    type="button"
                    className="lb-nav-btn next"
                    aria-label={t("nextAttachment")}
                    onClick={() => onSelectIndex(session.index + 1)}
                  >
                    <ChevronRight size={20} aria-hidden />
                  </button>
                ) : null}
              </div>

              {count > 1 ? (
                <div className="lb-strip" role="list" aria-label={t("attachmentThumbnails")}>
                  {stripEntriesWithKeys(session.items).map(({ key, item, index }) => (
                    <LightboxStripThumb
                      key={key}
                      attachment={item}
                      active={index === session.index}
                      onSelect={() => onSelectIndex(index)}
                    />
                  ))}
                </div>
              ) : null}

              <LightboxToastStack
                undo={undo}
                feedback={feedback}
                inLightbox
                mobile={mobile}
                onUndo={onUndo}
              />
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      ) : null}

      {!session && (undo || feedback)
        ? createPortal(
            <LightboxToastStack
              undo={undo}
              feedback={feedback}
              inLightbox={false}
              mobile={mobile}
              onUndo={onUndo}
            />,
            document.body,
          )
        : null}
    </>
  );
}
