/**
 * [INPUT]: Localized labels and two public blog illustrations.
 * [OUTPUT]: Compares a collage and a folding stack in HTML with a shared dialog named for the selected image.
 * [POS]: Interactive example in the image section of Design Details.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import Image from "next/image";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../icons";

type DemoCopy = SiteCatalog["designNotes"]["imageStack"]["demo"];

export function ImageStackComparison({ copy }: { copy: DemoCopy }) {
  const images = [
    { src: "/blog/how-i-build-with-bottega.jpg", alt: copy.tools },
    { src: "/blog/why-i-built-bottega.jpg", alt: copy.paper },
  ];
  const stack = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<"closed" | "opening" | "open">("closed");
  const [index, setIndex] = useState(0);
  const expanded = phase !== "closed";

  // A second tap while the cover is moving must not open the gallery.
  useLayoutEffect(() => {
    if (phase !== "opening") return;
    let active = true;
    const transitions = stack.current!.getAnimations();
    void Promise.allSettled(transitions.map((animation) => animation.finished)).then(() => {
      if (active) setPhase("open");
    });
    return () => {
      active = false;
    };
  }, [phase]);

  function thumbnail(position: number, enabled = true) {
    const image = images[position];
    return (
      <button
        type="button"
        className="image-thumbnail"
        disabled={!enabled}
        aria-hidden={!enabled}
        aria-haspopup="dialog"
        aria-label={copy.preview.replace("{image}", image.alt)}
        onClick={() => {
          // showModal moves focus immediately, so the dialog must already name this cover.
          flushSync(() => setIndex(position));
          dialog.current!.showModal();
        }}
      >
        <Image src={image.src} alt="" width={1280} height={720} />
      </button>
    );
  }

  function navigate(step: number) {
    setIndex((current) => (current + step + images.length) % images.length);
  }

  return (
    <div className="image-comparison" data-markdown-ignore="true">
      <figure>
        <figcaption>T3 Code</figcaption>
        <div className="image-message">
          <div className="image-collage">
            {thumbnail(0)}
            {thumbnail(1)}
          </div>
          <div className="image-question">{copy.question}</div>
        </div>
      </figure>
      <figure>
        <figcaption>Bottega</figcaption>
        <div className="image-message">
          <div className="image-stack" data-expanded={expanded} ref={stack}>
            <button
              className="image-stack-toggle"
              type="button"
              aria-expanded={expanded}
              aria-label={expanded ? copy.collapseImages : copy.expandImages}
              onClick={() => setPhase(expanded ? "closed" : "opening")}
            >
              <span aria-hidden={!expanded}>{copy.collapse}</span>
              <span aria-hidden={expanded}>{copy.expand}</span>
            </button>
            {thumbnail(0, phase === "open")}
            <div className="image-stack-back">{thumbnail(1, phase === "open")}</div>
          </div>
          <div className="image-question">{copy.question}</div>
        </div>
      </figure>
      <dialog
        ref={dialog}
        className="image-preview"
        aria-label={copy.preview.replace("{image}", images[index].alt)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          navigate(event.key === "ArrowLeft" ? -1 : 1);
        }}
      >
        <button type="button" aria-label={copy.close} onClick={() => dialog.current!.close()}>
          <Stroke d={D.x} size={22} />
        </button>
        <Image {...images[index]} width={1280} height={720} />
        <div className="image-preview-controls">
          <button type="button" aria-label={copy.previous} onClick={() => navigate(-1)}>
            <Stroke d={D.chevronLeft} size={22} />
          </button>
          <span aria-live="polite" aria-atomic="true">
            {index + 1} / {images.length}
          </span>
          <button type="button" aria-label={copy.next} onClick={() => navigate(1)}>
            <Stroke d={D.chevronRight} size={22} />
          </button>
        </div>
      </dialog>
    </div>
  );
}
