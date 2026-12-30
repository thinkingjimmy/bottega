/**
 * [INPUT]: A local release image, its intrinsic dimensions and localized viewer controls.
 * [OUTPUT]: A lazy thumbnail and keyboard-accessible full-size view with pause and zoom.
 * [POS]: Media attached to individual Changelog bullets.
 * [PROTOCOL]: Update this header when making changes.
 */
"use client";

import { useEffect, useRef, useState } from "react";
import type { EntryImage } from "@/lib/changelog";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Glyph, Stroke } from "../icons";
import styles from "./media.module.css";

type ImageProps = { image: EntryImage; version: string; copy: SiteCatalog["changelog"]["image"] };

function Frame({ image, paused }: { image: EntryImage; paused: boolean }) {
  const original = useRef<HTMLImageElement>(null);
  const frame = useRef<HTMLCanvasElement>(null);
  function freeze() {
    const source = original.current;
    if (source?.naturalWidth && frame.current) {
      frame.current.width = source.naturalWidth;
      frame.current.height = source.naturalHeight;
      frame.current.getContext("2d")?.drawImage(source, 0, 0);
    }
  }
  useEffect(() => {
    if (paused) freeze();
  }, [paused]);

  return (
    <>
      {/* Native files retain the original animation and can be drawn to a local still frame. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={original}
        src={image.src}
        alt={image.alt}
        width={image.width}
        height={image.height}
        loading="lazy"
        decoding="async"
        onLoad={freeze}
      />
      {paused && <canvas ref={frame} aria-hidden="true" />}
    </>
  );
}

export function ReleaseImage({ image, version, copy }: ImageProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [paused, setPaused] = useState(false);
  const animated = image.animated ?? false;
  useEffect(() => {
    if (!animated) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setPaused(media.matches);
    change();
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [animated]);
  const crop = image.src.endsWith("/model-picker-tabs.gif")
    ? "picker"
    : image.src.endsWith("/postcard.gif")
      ? "post"
      : undefined;
  const play = animated && (
    <button
      type="button"
      className={styles.iconKey}
      aria-label={paused ? copy.play : copy.pause}
      onClick={() => setPaused(!paused)}
    >
      <Glyph d={paused ? D.play : D.pause} size={15} />
    </button>
  );
  return (
    <figure
      className={styles.shot}
      style={{ maxWidth: crop === "picker" ? 360 : Math.min(image.width ?? 720, 720) }}
    >
      <button
        type="button"
        className={styles.expandShot}
        aria-haspopup="dialog"
        aria-label={copy.expand + " · " + image.alt}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <span className={styles.inlineShot} data-crop={crop}>
          <Frame image={image} paused={animated && paused} />
        </span>
        <span className={styles.enlarge}>
          <Stroke d={D.maximize} />
        </span>
      </button>
      {play}
      <dialog
        className={styles.pictureDialog}
        ref={dialog}
        aria-label={version + " · " + image.alt}
        onClose={() => {
          setOpen(false);
          setZoom(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className={styles.pictureHead}>
          <span className="mono">{version}</span>
          {play}
          <button
            type="button"
            className={styles.iconKey}
            aria-label={zoom ? copy.fit : copy.zoom}
            onClick={() => setZoom(!zoom)}
          >
            <Stroke d={zoom ? D.minimize : D.maximize} size={18} />
          </button>
          <button
            type="button"
            className={styles.iconKey}
            aria-label={copy.close}
            onClick={() => dialog.current?.close()}
          >
            <Stroke d={D.x} size={20} />
          </button>
        </div>
        {open && (
          <div className={styles.picturePan}>
            <button
              type="button"
              className={styles.pictureInner}
              aria-label={zoom ? copy.fit : copy.zoom}
              data-zoom={zoom}
              onClick={() => setZoom(!zoom)}
              style={{ width: zoom ? Math.max(660, (image.width ?? 720) * 1.5) : image.width }}
            >
              <Frame image={image} paused={animated && paused} />
            </button>
          </div>
        )}
        <p>{image.alt}</p>
      </dialog>
    </figure>
  );
}
