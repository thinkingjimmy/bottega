/**
 * [INPUT]: Attachment lists containing mixed image, video, audio, and generic file items.
 * [OUTPUT]: Verifies cover selection priority (image/video before leading audio, audio fallback, undefined otherwise) and media formatting helpers.
 * [POS]: Unit test for apps/base/src/ui/media/coverAttachment.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import type { Attachment } from "../../core/model/base-values";
import {
  formatDuration,
  formatFileSize,
  isAudioAttachment,
  isImageAttachment,
  isVideoAttachment,
  pickCoverAttachmentIndex,
} from "./coverAttachment";

const att = (idChar: string, name: string, type: string, size = 1024): Attachment => ({
  id: `${idChar.repeat(64)}.bin`,
  name,
  type,
  size,
});

describe("coverAttachment", () => {
  it("skips leading audio and generic files to pick the first image or video", () => {
    const audio = att("1", "voice.mp3", "audio/mpeg");
    const doc = att("2", "notes.pdf", "application/pdf");
    const video = att("3", "clip.mp4", "video/mp4");
    const image = att("4", "still.png", "image/png");

    expect(pickCoverAttachmentIndex([audio, doc, video, image])).toBe(2);
    expect(pickCoverAttachmentIndex([audio, image, video])).toBe(1);
  });

  it("falls back to the first audio attachment when no image or video is present", () => {
    const doc = att("1", "brief.pdf", "application/pdf");
    const audio1 = att("2", "track-a.flac", "audio/flac");
    const audio2 = att("3", "track-b.wav", "audio/wav");

    expect(pickCoverAttachmentIndex([doc, audio1, audio2])).toBe(1);
  });

  it("returns -1 when only generic files or no attachments exist", () => {
    const doc = att("1", "spec.pdf", "application/pdf");

    expect(pickCoverAttachmentIndex([])).toBe(-1);
    expect(pickCoverAttachmentIndex([doc])).toBe(-1);
  });

  it("classifies MIME prefixes case-insensitively and formats duration and file size", () => {
    expect(isImageAttachment(att("a", "a.png", "IMAGE/PNG"))).toBe(true);
    expect(isVideoAttachment(att("b", "b.mp4", "Video/MP4"))).toBe(true);
    expect(isAudioAttachment(att("c", "c.flac", "Audio/FLAC"))).toBe(true);

    expect(formatDuration(undefined)).toBeUndefined();
    expect(formatDuration(0)).toBeUndefined();
    expect(formatDuration(Number.NaN)).toBeUndefined();
    expect(formatDuration(12.4)).toBe("00:12");
    expect(formatDuration(75)).toBe("01:15");
    expect(formatDuration(3665)).toBe("1:01:05");

    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(2 * 1024 * 1024)).toBe("2.0 MB");
  });
});
