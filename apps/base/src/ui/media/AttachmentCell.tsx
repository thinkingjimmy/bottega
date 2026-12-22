/**
 * [INPUT]: A Base attachment column cell, row-height tier, column width, writability, and Lightbox / refresh callbacks.
 * [OUTPUT]: Rich-media attachment cell with compact 28x28 and adaptive non-compact thumbnails, video first frames, audio/file chips, empty dashed upload button, and atomic delta uploads.
 * [POS]: Rendered inside TableCellDisplay for both writable and read-only attachment columns.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { Music, Paperclip, Play, Plus } from "lucide-react";
import {
  attachmentValue,
  type Attachment,
  type BaseColumn,
  type BaseRow,
} from "../../core/model/base-values";
import type { TableRowHeight } from "../../core/model/views";
import { saveRowChanges } from "../../data/attachments";
import type { BaseTable } from "../../data/catalog";
import { useBaseText, useWriteErrorText } from "../i18n/translate";
import {
  formatDuration,
  isAudioAttachment,
  isImageAttachment,
  isVideoAttachment,
} from "./coverAttachment";
import { hostSdk, resolveFileUrl, subscribeFileAccess } from "./hostMedia";
import type { LightboxRequest } from "./Lightbox";
import { useVideoFrame } from "./videoFrameCache";
import "./media.css";

const desktopThumbHeights: Readonly<Record<Exclude<TableRowHeight, "compact">, number>> = {
  medium: 52,
  tall: 96,
  extraTall: 150,
};

const mobileThumbHeights: Readonly<Record<Exclude<TableRowHeight, "compact">, number>> = {
  medium: 56,
  tall: 96,
  extraTall: 140,
};

function thumbDimensions(
  columnWidth: number,
  rowHeight: TableRowHeight,
  mobile: boolean,
  hasRail: boolean,
): { width: number; height: number; availableWidth: number } {
  if (rowHeight === "compact") {
    const availableWidth = Math.max(28, columnWidth - (mobile ? 14 : 20));
    return { width: 28, height: 28, availableWidth };
  }
  const maxHeight = mobile ? mobileThumbHeights[rowHeight] : desktopThumbHeights[rowHeight];
  const availableWidth = Math.max(44, columnWidth - (mobile ? 14 : 20) - (hasRail ? 34 : 0));
  const ratio = mobile ? 4 / 3 : 16 / 9;
  let height = maxHeight;
  let width = Math.round(height * ratio);
  if (width > availableWidth) {
    width = Math.max(44, availableWidth);
    height = Math.min(maxHeight, Math.round(width / ratio));
  }
  return { width, height, availableWidth };
}

function ImageThumbButton({
  attachment,
  width,
  height,
  overflowBadge,
  isFirstControl,
  onClick,
}: {
  attachment: Attachment;
  width: number;
  height: number;
  overflowBadge?: number | undefined;
  isFirstControl: boolean;
  onClick: () => void;
}) {
  const t = useBaseText();
  const signedUrl = useSyncExternalStore(subscribeFileAccess, () => resolveFileUrl(attachment.id));
  const [failedUrl, setFailedUrl] = useState<string>();
  const failed = failedUrl === signedUrl;

  return (
    <button
      type="button"
      className="media-thumb"
      data-cell-control={isFirstControl ? "" : undefined}
      style={{ width, height }}
      aria-label={t("previewAttachment", { name: attachment.name })}
      onClick={onClick}
    >
      {!failed && signedUrl ? (
        <img
          src={signedUrl}
          alt={attachment.name}
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(signedUrl)}
        />
      ) : (
        <div className="vid-placeholder">
          <span className="vid-placeholder-label">{attachment.name}</span>
        </div>
      )}
      {overflowBadge ? <span className="thumb-count-badge">+{overflowBadge}</span> : null}
    </button>
  );
}

function VideoThumbButton({
  attachment,
  width,
  height,
  compact,
  overflowBadge,
  isFirstControl,
  onClick,
}: {
  attachment: Attachment;
  width: number;
  height: number;
  compact: boolean;
  overflowBadge?: number | undefined;
  isFirstControl: boolean;
  onClick: () => void;
}) {
  const t = useBaseText();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const frame = useVideoFrame(attachment, buttonRef);
  const duration = frame?.status === "ready" ? formatDuration(frame.duration) : undefined;

  return (
    <button
      ref={buttonRef}
      type="button"
      className="media-thumb"
      data-cell-control={isFirstControl ? "" : undefined}
      style={{ width, height }}
      aria-label={t("previewAttachment", { name: attachment.name })}
      onClick={onClick}
    >
      {frame?.status === "ready" ? (
        <img src={frame.url} alt={attachment.name} decoding="async" />
      ) : (
        <div className="vid-placeholder">
          <span className="vid-placeholder-label">{attachment.name}</span>
        </div>
      )}
      <span className="vid-play-badge" aria-hidden>
        <Play size={compact ? 9 : 13} fill="currentColor" />
      </span>
      {duration ? <span className="vid-dur-badge">{duration}</span> : null}
      {overflowBadge ? <span className="thumb-count-badge">+{overflowBadge}</span> : null}
    </button>
  );
}

export function AttachmentCell({
  table,
  row,
  column,
  rowHeight,
  writable,
  mobile = false,
  columnWidth,
  onOpenLightbox,
  onRefresh,
  onError,
}: {
  table: BaseTable;
  row: BaseRow;
  column: BaseColumn;
  rowHeight: TableRowHeight;
  writable: boolean;
  mobile?: boolean | undefined;
  columnWidth: number;
  onOpenLightbox: (request: LightboxRequest) => void;
  onRefresh?: (() => Promise<number>) | undefined;
  onError?: ((message: string) => void) | undefined;
}) {
  const t = useBaseText();
  const writeErrorText = useWriteErrorText();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const items = attachmentValue(row.values[column.id]);
  const canEdit = writable && row.key !== null && !column.generated;
  const compact = rowHeight === "compact";

  function openAt(index: number) {
    onOpenLightbox({
      items,
      index,
      table,
      row,
      column,
      canRemove: canEdit,
    });
  }

  function triggerFilePicker() {
    if (!canEdit || uploading) return;
    inputRef.current?.click();
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!selectedFiles.length || !canEdit || uploading) return;

    setUploading(true);
    void (async () => {
      const filesApi = hostSdk()?.files;
      if (!filesApi) throw new Error(t("changeFailed"));
      const uploaded: Attachment[] = [];
      for (const file of selectedFiles) {
        const result = await filesApi.put(file, file.name);
        uploaded.push({
          id: result.id,
          name: file.name,
          type: result.type?.trim() || "application/octet-stream",
          size: result.size ?? file.size,
        });
      }
      await saveRowChanges({
        table,
        row,
        attachmentDeltas: { [column.id]: { add: uploaded, position: "append" } },
      });
      await onRefresh?.();
    })()
      .then(() => {
        setUploading(false);
      })
      .catch((cause: unknown) => {
        setUploading(false);
        onError?.(writeErrorText(cause));
      });
  }

  const fileInput = canEdit ? (
    <input
      ref={inputRef}
      type="file"
      multiple
      className="media-file-input"
      tabIndex={-1}
      aria-hidden="true"
      onChange={handleFileChange}
    />
  ) : null;

  if (!items.length) {
    return (
      <div className="media-cell" data-empty="true">
        {fileInput}
        {canEdit ? (
          <button
            type="button"
            className="media-cell-empty-btn"
            data-cell-control=""
            disabled={uploading}
            aria-label={t("addAttachment")}
            onClick={triggerFilePicker}
          >
            <Plus size={14} aria-hidden />
            {!compact && !mobile ? (
              <span>{uploading ? t("attachmentUploading") : t("addShort")}</span>
            ) : null}
          </button>
        ) : (
          <span aria-hidden className="empty-cell">
            ·
          </span>
        )}
      </div>
    );
  }

  const hasDesktopRail = !mobile && !compact && (canEdit || items.length > 1);
  const { width, height, availableWidth } = thumbDimensions(
    columnWidth,
    rowHeight,
    mobile,
    hasDesktopRail,
  );
  const gap = compact ? 5 : 6;

  let visibleCount: number;
  if (compact) {
    const budget = availableWidth - (canEdit ? 31 : 0);
    const maxWithoutMore = Math.max(1, Math.floor((budget + gap) / (width + gap)));
    visibleCount =
      items.length <= maxWithoutMore
        ? items.length
        : Math.max(1, Math.floor((budget - 34 + gap) / (width + gap)));
  } else if (mobile) {
    visibleCount = 1;
  } else {
    visibleCount = Math.max(1, Math.floor((availableWidth + gap) / (width + gap)));
  }

  const shown = items.slice(0, visibleCount);
  const overflow = items.length - shown.length;
  const firstIsVisual =
    shown[0] !== undefined && (isImageAttachment(shown[0]) || isVideoAttachment(shown[0]));
  const overlayMobileCount = mobile && !compact && overflow > 0 && firstIsVisual;
  const showInlineMore = overflow > 0 && !overlayMobileCount;
  const showCompactAdd = canEdit && compact && !mobile;

  return (
    <div className="media-cell">
      {fileInput}
      {shown.map((item, idx) => {
        const isLastShown = idx === shown.length - 1;
        const badgeCount = overlayMobileCount && isLastShown ? overflow : undefined;
        if (isImageAttachment(item)) {
          return (
            <ImageThumbButton
              key={item.id}
              attachment={item}
              width={width}
              height={height}
              overflowBadge={badgeCount}
              isFirstControl={idx === 0}
              onClick={() => openAt(idx)}
            />
          );
        }
        if (isVideoAttachment(item)) {
          return (
            <VideoThumbButton
              key={item.id}
              attachment={item}
              width={width}
              height={height}
              compact={compact}
              overflowBadge={badgeCount}
              isFirstControl={idx === 0}
              onClick={() => openAt(idx)}
            />
          );
        }
        return (
          <button
            key={item.id}
            type="button"
            className="att-chip"
            data-cell-control={idx === 0 ? "" : undefined}
            aria-label={t("previewAttachment", { name: item.name })}
            onClick={() => openAt(idx)}
          >
            {isAudioAttachment(item) ? (
              <Music size={13} aria-hidden />
            ) : (
              <Paperclip size={13} aria-hidden />
            )}
            <span className="att-chip-name">{item.name}</span>
          </button>
        );
      })}

      {hasDesktopRail ? (
        <div className="media-cell-rail">
          {canEdit ? (
            <button
              type="button"
              className="att-add-btn"
              disabled={uploading}
              aria-label={t("addAttachment")}
              onClick={triggerFilePicker}
            >
              <Plus size={14} aria-hidden />
            </button>
          ) : null}
          {showInlineMore ? (
            <button
              type="button"
              className="att-more-pill"
              aria-label={t("moreAttachments", { count: overflow })}
              onClick={() => openAt(shown.length)}
            >
              +{overflow}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {showInlineMore ? (
            <button
              type="button"
              className="att-more-pill"
              aria-label={t("moreAttachments", { count: overflow })}
              onClick={() => openAt(shown.length)}
            >
              +{overflow}
            </button>
          ) : null}
          {showCompactAdd ? (
            <button
              type="button"
              className="att-add-btn"
              disabled={uploading}
              aria-label={t("addAttachment")}
              onClick={triggerFilePicker}
            >
              <Plus size={13} aria-hidden />
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
