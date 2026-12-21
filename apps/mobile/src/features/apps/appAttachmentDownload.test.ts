/**
 * [INPUT]: Fake HTTP HEAD responses, preview download results/errors, and abort signals.
 * [OUTPUT]: Verifies mobile App attachment download status mapping including HEAD-200/GET-401 recovery and share cleanup.
 * [POS]: Unit tests for the mobile App attachment download adapter.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";
import type { AttachmentPreviewFile } from "../../lib/attachmentDownload";
import { downloadAndShareAppAttachment } from "./appAttachmentDownload";

const url =
  "https://host.example/api/app-files/project/~grant.sig/" +
  "a".repeat(64) +
  ".flac?download=1&name=Master%20track.flac";
const attachment = { name: "Master track.flac", mimeType: "audio/flac" };

describe("downloadAndShareAppAttachment", () => {
  it("runs HEAD precheck, downloads via preview helper, shares, disposes, and returns dismissed", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    const share = vi.fn(async () => {});
    const dispose = vi.fn();
    const downloadForPreview = vi.fn(async (): Promise<AttachmentPreviewFile> => ({
      uri: "file:///cache/master.flac",
      share,
      dispose,
    }));
    const controller = new AbortController();

    const status = await downloadAndShareAppAttachment({
      url,
      attachment,
      signal: controller.signal,
      fetch: fetchMock,
      isSharingAvailable: async () => true,
      downloadForPreview,
    });

    expect(status).toBe("dismissed");
    expect(fetchMock).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ method: "HEAD", signal: controller.signal }),
    );
    expect(downloadForPreview).toHaveBeenCalledWith({
      url,
      attachment,
      signal: controller.signal,
    });
    expect(share).toHaveBeenCalledWith(controller.signal);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("maps HEAD 401 to unauthorized, 404 to not_found, and 403 to terminal failed before downloading", async () => {
    const downloadForPreview = vi.fn();

    for (const [httpStatus, expected] of [
      [401, "unauthorized"],
      [403, "failed"],
      [404, "not_found"],
    ] as const) {
      expect(
        await downloadAndShareAppAttachment({
          url,
          attachment,
          signal: new AbortController().signal,
          fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: httpStatus })),
          isSharingAvailable: async () => true,
          downloadForPreview,
        }),
      ).toBe(expected);
    }

    expect(downloadForPreview).not.toHaveBeenCalled();
  });

  it("preserves GET 401 and 404 status after HEAD 200 so expired grants still trigger renewal", async () => {
    for (const nativeMessage of [
      "Unable to download: response has status 401",
      "Unable to download: response has status: 401",
    ]) {
      expect(
        await downloadAndShareAppAttachment({
          url,
          attachment,
          signal: new AbortController().signal,
          fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: 200 })),
          isSharingAvailable: async () => true,
          downloadForPreview: async () => {
            throw new Error("Could not download the attachment.", {
              cause: new Error(nativeMessage),
            });
          },
        }),
      ).toBe("unauthorized");
    }

    expect(
      await downloadAndShareAppAttachment({
        url,
        attachment,
        signal: new AbortController().signal,
        fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: 200 })),
        isSharingAvailable: async () => true,
        downloadForPreview: async () => {
          throw new Error("Could not download the attachment.", {
            cause: new Error("response has status: 404"),
          });
        },
      }),
    ).toBe("not_found");
  });

  it("returns unavailable, cancelled on abort, and failed with disposal on download/share errors", async () => {
    expect(
      await downloadAndShareAppAttachment({
        url,
        attachment,
        signal: new AbortController().signal,
        fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: 200 })),
        isSharingAvailable: async () => false,
        downloadForPreview: vi.fn(),
      }),
    ).toBe("unavailable");

    const aborted = new AbortController();
    aborted.abort();
    expect(
      await downloadAndShareAppAttachment({
        url,
        attachment,
        signal: aborted.signal,
        fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: 200 })),
        isSharingAvailable: async () => true,
        downloadForPreview: vi.fn(),
      }),
    ).toBe("cancelled");

    const dispose = vi.fn();
    expect(
      await downloadAndShareAppAttachment({
        url,
        attachment,
        signal: new AbortController().signal,
        fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: 200 })),
        isSharingAvailable: async () => true,
        downloadForPreview: async () => ({
          uri: "file:///cache/master.flac",
          share: async () => {
            throw new Error("share failed");
          },
          dispose,
        }),
      }),
    ).toBe("failed");
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
