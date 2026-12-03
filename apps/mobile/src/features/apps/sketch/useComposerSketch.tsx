/**
 * [INPUT]: The active composer key, queued attachments and native image custody.
 * [OUTPUT]: Create and edit actions scoped to the original draft, with one Sketch sheet.
 * [POS]: Used by new threads, active chats and queue editing on both mobile platforms.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { DraftComposerImageAttachment } from "../../../lib/composerImages";
import { refreshAssetUrl } from "../../../state/assets";
import { readSketchImage, readQueuedSketch } from "./attachment";
import { SketchSheet } from "./SketchSheet";
import { saveSketch, type SketchComposer, type SketchSession } from "./useComposerSketch.logic";

export function useComposerSketch(input: SketchComposer) {
  const [session, setSession] = useState<SketchSession | null>(null);
  const active = useRef<SketchComposer | null>(input);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an asynchronous save must target the currently mounted draft
  useLayoutEffect(() => {
    active.current = input;
    return () => {
      active.current = null;
    };
  });
  const [previousKey, setPreviousKey] = useState(input.key);
  if (previousKey !== input.key) {
    setPreviousKey(input.key);
    setSession(null);
  }
  const close = () => setSession(null);
  return {
    create: () => {
      if (input.enabled) setSession({ key: input.key, read: null });
    },
    edit: (image: DraftComposerImageAttachment) => {
      if (input.enabled)
        setSession({ key: input.key, original: image, read: () => readSketchImage(image) });
    },
    editQueued: (id: string) => {
      if (input.enabled)
        setSession({
          key: input.key,
          queuedId: id,
          read: async () => {
            const url = await refreshAssetUrl(input.environmentId, {
              _tag: "attachment",
              attachmentId: id,
              editableSketch: true,
            });
            if (!url) throw new Error("SKETCH_SOURCE_MISSING");
            return readQueuedSketch(url);
          },
        });
    },
    sheet:
      session && input.enabled && session.key === input.key ? (
        <SketchSheet
          read={session.read}
          close={close}
          save={(name, base64) => saveSketch(session, active, name, base64)}
        />
      ) : null,
  };
}
