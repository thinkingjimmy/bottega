/**
 * [INPUT]: A draft, a pending sketch write, and queued attachments.
 * [OUTPUT]: Checks file cleanup and preservation of the original on rejected saves.
 * [POS]: Unit tests for the mobile sketch save transaction.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  ChatAttachmentId,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  type ChatImageAttachment,
} from "@t3tools/contracts/chatAttachment";
import { expect, it, vi } from "vite-plus/test";
import type { DraftComposerImageAttachment } from "../../../lib/composerImages";
import { abortComposerDraftOperations } from "../../../state/composerDraftOperations";
import { saveSketch, type SketchComposer } from "./useComposerSketch.logic";

const store = vi.hoisted(() => ({
  getDraft: vi.fn(),
  replace: vi.fn(),
  append: vi.fn(),
  write: vi.fn(),
  removeFile: vi.fn(),
}));

vi.mock("../../../state/use-composer-drafts", () => ({
  getComposerDraftSnapshot: store.getDraft,
  replaceComposerDraftAttachments: store.replace,
  appendComposerDraftAttachments: store.append,
}));
vi.mock("../../../lib/composerImages", () => ({
  removePersistedComposerAttachmentFile: store.removeFile,
}));
vi.mock("./attachment", () => ({ writeSketchImage: store.write }));

const replacementUri = "file:///documents/new-sketch.png";
const replacement: DraftComposerImageAttachment = {
  id: "replacement",
  name: "sketch-12345678-90ab-4cde-8f01-234567890abc.png",
  type: "image",
  sizeBytes: 3,
  mimeType: "image/png",
  fileUri: replacementUri,
  previewUri: replacementUri,
  editableSketch: true,
};

function setup(attachments: ReadonlyArray<DraftComposerImageAttachment> = []) {
  const draft = { attachments };
  const files = new Set([replacementUri]);
  store.getDraft.mockReset().mockReturnValue(draft);
  store.replace
    .mockReset()
    .mockImplementation((_key: string, next: ReadonlyArray<DraftComposerImageAttachment>) => {
      draft.attachments = next;
    });
  store.append.mockReset().mockImplementation(
    (
      _key: string,
      incoming: ReadonlyArray<DraftComposerImageAttachment>,
      options: {
        maxAttachments: number;
      },
    ) => {
      if (draft.attachments.length + incoming.length > options.maxAttachments)
        return incoming.length;
      draft.attachments = [...draft.attachments, ...incoming];
      return 0;
    },
  );
  store.write.mockReset().mockResolvedValue(replacement);
  store.removeFile.mockReset().mockImplementation(async (uri: string) => {
    files.delete(uri);
  });
  return { draft, files };
}

it("releases the new sketch when the draft is discarded during the file write", async () => {
  const original = { ...replacement, id: "original", fileUri: "file:///documents/original.png" };
  const { draft, files } = setup([original]);
  const active = {
    current: {
      key: "discarded-draft",
      enabled: true,
      environmentId: EnvironmentId.make("local"),
      queued: null,
    },
  };
  const write = Promise.withResolvers<DraftComposerImageAttachment>();
  store.write.mockReturnValueOnce(write.promise);

  const saving = saveSketch(
    { key: active.current.key, read: null, original },
    active,
    replacement.name,
    "AQID",
  );
  abortComposerDraftOperations(active.current.key);
  write.resolve(replacement);

  await expect(saving).rejects.toThrow("SKETCH_OWNER_EXPIRED");
  expect(draft.attachments).toEqual([original]);
  expect(files.has(replacementUri)).toBe(false);
});

function fullQueue(draft: { attachments: ReadonlyArray<DraftComposerImageAttachment> }) {
  const pending: ChatImageAttachment[] = Array.from(
    { length: PROVIDER_SEND_TURN_MAX_ATTACHMENTS },
    (_, index) => ({
      id: ChatAttachmentId.make("queued-" + index),
      name: "sketch.png",
      type: "image",
      mimeType: "image/png",
      sizeBytes: 3,
    }),
  );
  const active = {
    current: {
      key: "queued-draft",
      enabled: true,
      environmentId: EnvironmentId.make("local"),
      queued: {
        existingAttachments: pending,
        onRemoveExistingAttachment(id: string) {
          expect(draft.attachments).toContain(replacement);
          pending.splice(
            pending.findIndex((item) => item.id === id),
            1,
          );
        },
      },
    } satisfies SketchComposer,
  };
  return {
    active,
    pending,
    session: { key: active.current.key, read: null, queuedId: "queued-0" },
  };
}

it("keeps the queued sketch if the remaining attachment slot is occupied", async () => {
  const existing = { ...replacement, id: "draft-sketch" };
  const { draft, files } = setup([existing]);
  const { active, pending, session } = fullQueue(draft);

  await expect(saveSketch(session, active, replacement.name, "AQID")).rejects.toThrow(
    "SKETCH_ATTACHMENT_LIMIT",
  );
  expect(pending[0]?.id).toBe(session.queuedId);
  expect(draft.attachments).toEqual([existing]);
  expect(files.has(replacementUri)).toBe(false);
});

it("reuses the queued sketch slot and removes the original after attaching the replacement", async () => {
  const { draft, files } = setup();
  const { active, pending, session } = fullQueue(draft);

  await saveSketch(session, active, replacement.name, "AQID");

  expect(pending).toHaveLength(PROVIDER_SEND_TURN_MAX_ATTACHMENTS - 1);
  expect(pending.some((item) => item.id === session.queuedId)).toBe(false);
  expect(draft.attachments).toEqual([replacement]);
  expect(files.has(replacementUri)).toBe(true);
});
