/**
 * [INPUT]: A video attachment and renewable signed URLs / accessExpiresAt from the App SDK.
 * [OUTPUT]: A native <video> player with three-layer expiry recovery (seeking check, error renew, 1200 ms unbuffered stall watchdog) that never hot-swaps a playing source on fileaccesschange.
 * [POS]: Used by Lightbox to play videos reliably across Web, Desktop, Mobile WebView, and 60-minute asset grant boundaries.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState } from "react";
import { RotateCw, VideoOff } from "lucide-react";
import type { Attachment } from "../../core/model/base-values";
import { useBaseText } from "../i18n/translate";
import { hostSdk, readFileAccessExpiresAt, resolveFileUrl } from "./hostMedia";

const EXPIRY_LEAD_MS = 30_000;
const STALL_WATCHDOG_MS = 1_200;
const MAX_RECOVERY_ATTEMPTS = 3;

function isTimeBuffered(video: HTMLVideoElement, targetTime: number): boolean {
  const ranges = video.buffered;
  for (let i = 0; i < ranges.length; i += 1) {
    if (targetTime >= ranges.start(i) - 0.05 && targetTime <= ranges.end(i) + 0.05) {
      return true;
    }
  }
  return false;
}

function isNearExpiry(expiresAt: number | undefined): boolean {
  if (expiresAt === undefined || !Number.isFinite(expiresAt)) return false;
  // oxlint-disable-next-line effecttsgo/global-date -- Compare against SDK accessExpiresAt epoch ms.
  return Date.now() >= expiresAt - EXPIRY_LEAD_MS;
}

export function ResilientVideo({
  attachment,
  onDuration,
}: {
  attachment: Attachment;
  onDuration?: ((duration: number) => void) | undefined;
}) {
  const t = useBaseText();
  const [source, setSource] = useState(() => ({
    url: resolveFileUrl(attachment.id),
    expiresAt: readFileAccessExpiresAt(),
    revision: 0,
  }));
  const [failed, setFailed] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const activeSourceRef = useRef<{ url: string; expiresAt: number | undefined }>({
    url: "",
    expiresAt: undefined,
  });
  const latestAccessRef = useRef<{ url: string; expiresAt: number | undefined }>({
    url: "",
    expiresAt: undefined,
  });
  const pendingResumeRef = useRef<{ time: number; play: boolean } | null>(null);
  const resumingSeekRef = useRef(false);
  const recoveryTicketRef = useRef(0);
  const attemptsRef = useRef(0);
  const renewingRef = useRef<Promise<void> | null>(null);
  const stallTimerRef = useRef<number | undefined>(undefined);
  const lastTimeRef = useRef<number>(-1);
  const mountedRef = useRef(true);

  const clearStallWatchdog = () => {
    if (stallTimerRef.current !== undefined) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = undefined;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (stallTimerRef.current !== undefined) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = undefined;
      }
    };
  }, []);

  useEffect(() => {
    activeSourceRef.current = { url: source.url, expiresAt: source.expiresAt };
    if (source.revision > 0) {
      videoRef.current?.load();
    }
  }, [source]);

  useEffect(() => {
    latestAccessRef.current = {
      url: resolveFileUrl(attachment.id),
      expiresAt: readFileAccessExpiresAt(),
    };
    const host = hostSdk();
    if (typeof host?.on !== "function") return;
    return host.on("fileaccesschange", () => {
      // Cache only the renewed prefix and expiry; never hot-swap a playing <video>.src.
      latestAccessRef.current = {
        url: resolveFileUrl(attachment.id),
        expiresAt: readFileAccessExpiresAt(),
      };
    });
  }, [attachment.id]);

  function ensureFreshAccess(forceRenew: boolean): Promise<void> {
    const latest = latestAccessRef.current;
    const active = activeSourceRef.current;
    if (!forceRenew && latest.url && latest.url !== active.url && !isNearExpiry(latest.expiresAt)) {
      return Promise.resolve();
    }
    if (!renewingRef.current) {
      const assets = hostSdk()?.assets;
      renewingRef.current = Promise.resolve(assets?.renew?.())
        .then(() => {
          latestAccessRef.current = {
            url: resolveFileUrl(attachment.id),
            expiresAt: readFileAccessExpiresAt(),
          };
        })
        .catch(() => {
          // Keep the last known URL so caller can decide whether to fail after bounded retries.
        })
        .then(() => {
          renewingRef.current = null;
        });
    }
    return renewingRef.current;
  }

  function recoverPlayback(reason: "seeking" | "error" | "stall", targetTime?: number) {
    clearStallWatchdog();
    if (attemptsRef.current >= MAX_RECOVERY_ATTEMPTS) {
      setFailed(true);
      return;
    }
    const isProactiveSeek = reason === "seeking";
    const video = videoRef.current;
    const resumeTime =
      targetTime ?? (video && Number.isFinite(video.currentTime) ? video.currentTime : 0);
    const shouldPlay = isProactiveSeek
      ? Boolean(video && !video.paused)
      : Boolean((video && !video.paused) || pendingResumeRef.current?.play);

    const previousUrl = activeSourceRef.current.url;
    const previousExpiry = activeSourceRef.current.expiresAt;
    const forceRenew =
      !isProactiveSeek ||
      latestAccessRef.current.url === previousUrl ||
      isNearExpiry(latestAccessRef.current.expiresAt);
    const ticket = (recoveryTicketRef.current += 1);

    if (!isProactiveSeek) {
      attemptsRef.current += 1;
    }

    void ensureFreshAccess(forceRenew).then(() => {
      if (!mountedRef.current || recoveryTicketRef.current !== ticket) return;
      const freshUrl = latestAccessRef.current.url || resolveFileUrl(attachment.id);
      const freshExpiry = latestAccessRef.current.expiresAt;
      const accessRefreshed =
        Boolean(freshUrl) &&
        !isNearExpiry(freshExpiry) &&
        (freshUrl !== previousUrl || freshExpiry !== previousExpiry);
      if (isProactiveSeek && !accessRefreshed) {
        attemptsRef.current += 1;
        if (attemptsRef.current >= MAX_RECOVERY_ATTEMPTS) {
          setFailed(true);
        } else {
          const currentVideo = videoRef.current;
          if (
            currentVideo &&
            !currentVideo.ended &&
            (!currentVideo.paused || currentVideo.seeking) &&
            !isTimeBuffered(currentVideo, currentVideo.currentTime)
          ) {
            armStallWatchdog();
          }
        }
        return;
      }
      pendingResumeRef.current = { time: resumeTime, play: shouldPlay };
      setFailed(false);
      setSource((previous) => ({
        url: freshUrl,
        expiresAt: freshExpiry,
        revision: previous.revision + 1,
      }));
    });
  }

  function armStallWatchdog() {
    clearStallWatchdog();
    stallTimerRef.current = window.setTimeout(() => {
      stallTimerRef.current = undefined;
      const video = videoRef.current;
      if (!video || !mountedRef.current || video.ended) return;
      if (video.paused && !video.seeking) return;
      if (video.readyState >= 3 && isTimeBuffered(video, video.currentTime)) return;
      recoverPlayback("stall", video.currentTime);
    }, STALL_WATCHDOG_MS);
  }

  function handleSeeking() {
    const video = videoRef.current;
    if (!video) return;
    if (resumingSeekRef.current) {
      resumingSeekRef.current = false;
      if (!isTimeBuffered(video, video.currentTime)) {
        armStallWatchdog();
      }
      return;
    }
    const target = video.currentTime;
    if (isTimeBuffered(video, target)) {
      clearStallWatchdog();
      return;
    }
    const hasNewerUrl =
      Boolean(latestAccessRef.current.url) &&
      latestAccessRef.current.url !== activeSourceRef.current.url;
    if (hasNewerUrl || isNearExpiry(activeSourceRef.current.expiresAt)) {
      recoverPlayback("seeking", target);
      return;
    }
    armStallWatchdog();
  }

  function handleLoadedMetadata() {
    const video = videoRef.current;
    if (!video) return;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      onDuration?.(video.duration);
    }
    const pending = pendingResumeRef.current;
    if (!pending) return;
    pendingResumeRef.current = null;
    const clampedTime =
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.min(Math.max(0, pending.time), video.duration)
        : Math.max(0, pending.time);
    if (Math.abs(video.currentTime - clampedTime) > 0.01) {
      resumingSeekRef.current = true;
      try {
        video.currentTime = clampedTime;
      } catch {
        resumingSeekRef.current = false;
      }
    }
    if (pending.play) {
      void video.play().catch(() => {});
    }
  }

  function handlePlaybackHealthy() {
    resumingSeekRef.current = false;
    clearStallWatchdog();
    attemptsRef.current = 0;
    setFailed(false);
  }

  function handleTimeUpdate() {
    const video = videoRef.current;
    if (!video) return;
    if (video.currentTime !== lastTimeRef.current) {
      lastTimeRef.current = video.currentTime;
      clearStallWatchdog();
    }
  }

  function handleManualRetry() {
    resumingSeekRef.current = false;
    attemptsRef.current = 0;
    setFailed(false);
    recoverPlayback("error");
  }

  if (failed) {
    return (
      <div className="lb-video-fallback" role="alert">
        <VideoOff size={28} aria-hidden />
        <p className="lb-card-name">{attachment.name}</p>
        <p className="lb-card-meta">{t("videoLoadFailed")}</p>
        <button type="button" className="lb-btn" onClick={handleManualRetry}>
          <RotateCw size={15} aria-hidden />
          <span>{t("retry")}</span>
        </button>
      </div>
    );
  }

  return (
    <video
      ref={videoRef}
      className="lb-video"
      src={source.url}
      controls
      playsInline
      preload="metadata"
      aria-label={attachment.name}
      onLoadedMetadata={handleLoadedMetadata}
      onSeeking={handleSeeking}
      onSeeked={() => {
        resumingSeekRef.current = false;
      }}
      onWaiting={armStallWatchdog}
      onStalled={armStallWatchdog}
      onPlaying={handlePlaybackHealthy}
      onCanPlay={handlePlaybackHealthy}
      onCanPlayThrough={clearStallWatchdog}
      onTimeUpdate={handleTimeUpdate}
      onPause={() => {
        if (!videoRef.current?.seeking) clearStallWatchdog();
      }}
      onEnded={clearStallWatchdog}
      onError={() => {
        resumingSeekRef.current = false;
        recoverPlayback("error");
      }}
    />
  );
}
