/**
 * [INPUT]: The active draft, pending queue attachments and message permissions.
 * [OUTPUT]: New and edit actions and a lazy sketch dialog.
 * [POS]: Publishes one PNG into its original draft after the editor confirms.
 * [PROTOCOL]: Update this header when making changes.
 */
import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMessages } from "gt-react";
import { PROVIDER_SEND_TURN_MAX_ATTACHMENTS } from "@t3tools/contracts/chatAttachment";
import { sketchLabels } from "@t3tools/shared/bottega/sketch-labels";
import {
  useComposerDraftStore,
  type ComposerImageAttachment,
  type ComposerThreadTarget,
} from "../../../composerDraftStore";
import { releaseAttachmentUpload } from "../../../lib/attachmentUploadQueue";
import { randomUUID } from "../../../lib/randomUUID";
import { countPreparingComposerImages } from "../../../components/chat/preparingComposerImages";

const Workspace = lazy(() => import("../ui/SketchWorkspace"));
type OpenSketch = {
  key: string;
  read: (() => Promise<Blob>) | null;
  original?: ComposerImageAttachment;
  queuedId?: string;
};

export function useComposerSketch(input: {
  target: ComposerThreadTarget;
  key: string;
  enabled: boolean;
  queued: ReadonlyArray<{ attachment: { id: string } }> | null;
  removeQueued(id: string): void;
  focus(): void;
}) {
  const [session, setSession] = useState<OpenSketch | null>(null);
  const latest = useRef<typeof input | null>(input);
  const m = useMessages();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an asynchronous save must target the currently mounted draft
  useLayoutEffect(() => {
    latest.current = input;
    return () => {
      latest.current = null;
    };
  });
  const [previousKey, setPreviousKey] = useState(input.key);
  if (previousKey !== input.key) {
    setPreviousKey(input.key);
    setSession(null);
  }
  const close = () => {
    setSession(null);
    input.focus();
  };
  const save = async (file: File) => {
    const active = latest.current;
    if (
      !session ||
      !active?.enabled ||
      active.key !== session.key ||
      (session.queuedId && !active.queued?.some((item) => item.attachment.id === session.queuedId))
    )
      throw new Error("SKETCH_OWNER_EXPIRED");
    const store = useComposerDraftStore.getState();
    const draft = store.getComposerDraft(active.target);
    if (
      !session.original &&
      !session.queuedId &&
      (draft?.images.length ?? 0) +
        (draft?.files.length ?? 0) +
        (active.queued?.length ?? 0) +
        countPreparingComposerImages(active.key) >=
        PROVIDER_SEND_TURN_MAX_ATTACHMENTS
    )
      throw new Error("SKETCH_ATTACHMENT_LIMIT");
    const image: ComposerImageAttachment = {
      type: "image",
      id: randomUUID(),
      name: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      file,
      previewUrl: URL.createObjectURL(file),
      editableSketch: true,
    };
    const stored = session.original
      ? store.replaceSketchImage(active.target, session.original, image)
      : store.addImage(active.target, image);
    if (!stored) {
      URL.revokeObjectURL(image.previewUrl);
      throw new Error(session.original ? "SKETCH_OWNER_EXPIRED" : "SKETCH_ATTACHMENT_LIMIT");
    }
    if (session.original) releaseAttachmentUpload(session.original.id);
    if (session.queuedId) active.removeQueued(session.queuedId);
  };
  return {
    create: () => {
      if (input.enabled) setSession({ key: input.key, read: null });
    },
    edit: (image: ComposerImageAttachment) => {
      if (input.enabled)
        setSession({ key: input.key, original: image, read: async () => image.file });
    },
    editQueued: (id: string, url: string) => {
      if (input.enabled)
        setSession({
          key: input.key,
          queuedId: id,
          read: async () => {
            const response = await fetch(url);
            if (!response.ok) throw new Error("SKETCH_SOURCE_MISSING");
            return response.blob();
          },
        });
    },
    dialog:
      session && session.key === input.key
        ? createPortal(
            <Suspense fallback={null}>
              <Workspace
                key={session.original?.id ?? session.queuedId ?? session.key}
                labels={sketchLabels(m)}
                read={session.read}
                save={save}
                close={close}
              />
            </Suspense>,
            document.body,
          )
        : null,
  };
}
