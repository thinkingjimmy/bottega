/**
 * [INPUT]: A Base attachment (image, video, audio, or generic file) and renewable file access from the App SDK.
 * [OUTPUT]: A lazy cover thumbnail supporting signed images, offscreen-extracted video first frames with play/duration badges, and audio/file placeholder cards.
 * [POS]: Shared media cover renderer for Gallery, Kanban, and RowDetails.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useRef, useState, useSyncExternalStore } from "react";
import { Film, ImageOff, Music, Paperclip, Play } from "lucide-react";
import type { Attachment } from "../../core/model/base-values";
import { useBaseText } from "../../ui/i18n/translate";
import {
  formatDuration,
  isAudioAttachment,
  isImageAttachment,
  isVideoAttachment,
} from "../../ui/media/coverAttachment";
import { resolveFileUrl, subscribeFileAccess } from "../../ui/media/hostMedia";
import { useVideoFrame } from "../../ui/media/videoFrameCache";
import { ImageShimmer } from "./image-shimmer";
import "../../ui/media/media.css";

export function Thumbnail({ image }: { image: Attachment | undefined }) {
  const t = useBaseText();
  const containerRef = useRef<HTMLDivElement>(null);
  const isImage = Boolean(image && isImageAttachment(image));
  const isVideo = Boolean(image && isVideoAttachment(image));
  const isAudio = Boolean(image && isAudioAttachment(image));

  const signedUrl = useSyncExternalStore(subscribeFileAccess, () =>
    image && isImage ? resolveFileUrl(image.id) || undefined : undefined,
  );
  const [loaded, setLoaded] = useState<{ url: string; state: "ready" | "failed" }>();
  const url = loaded?.state === "ready" ? loaded.url : signedUrl;
  const state = loaded?.url === url ? loaded?.state : "loading";

  const videoFrame = useVideoFrame(isVideo ? image : undefined, containerRef);
  const duration = videoFrame?.status === "ready" ? formatDuration(videoFrame.duration) : undefined;

  if (!image) {
    return (
      <div className="thumbnail">
        <span className="thumbnail-empty">
          <ImageOff size={21} aria-hidden />
          {t("noImage")}
        </span>
      </div>
    );
  }

  if (isVideo) {
    return (
      <div ref={containerRef} className="thumbnail" data-media-kind="video">
        {videoFrame?.status === "ready" ? (
          <img src={videoFrame.url} alt={image.name} decoding="async" />
        ) : (
          <div className="vid-placeholder">
            <Film size={20} aria-hidden />
            <span className="vid-placeholder-label">{image.name}</span>
          </div>
        )}
        <span className="vid-play-badge" aria-hidden>
          <Play size={13} fill="currentColor" />
        </span>
        {duration ? <span className="vid-dur-badge">{duration}</span> : null}
      </div>
    );
  }

  if (isAudio) {
    return (
      <div className="thumbnail" data-media-kind="audio">
        <div className="audio-placeholder">
          <Music size={22} aria-hidden />
          <span className="audio-placeholder-name">{image.name}</span>
          <span className="audio-placeholder-sub">{t("audioAttachment")}</span>
        </div>
      </div>
    );
  }

  if (!isImage) {
    return (
      <div className="thumbnail" data-media-kind="file">
        <div className="audio-placeholder">
          <Paperclip size={20} aria-hidden />
          <span className="audio-placeholder-name">{image.name}</span>
          <span className="audio-placeholder-sub">{t("fileAttachment")}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="thumbnail" data-media-kind="image">
      {url && state !== "failed" ? (
        <>
          {state === "loading" ? (
            <ImageShimmer label={t("loadingImage")} className="thumbnail-wait" />
          ) : null}
          <img
            key={url}
            src={url}
            alt={image.name}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded({ url, state: "ready" })}
            onError={() => setLoaded({ url, state: "failed" })}
          />
        </>
      ) : (
        <span className="thumbnail-empty">
          <ImageOff size={21} aria-hidden />
          {t("noImage")}
        </span>
      )}
    </div>
  );
}
