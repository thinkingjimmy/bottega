/**
 * [INPUT]: Mocked HTTP GET responses, Blob download triggers, and abort signals.
 * [OUTPUT]: Verifies Web/Desktop parent-window GET status handling, RFC 5987 filename parsing, and failure paths.
 * [POS]: Unit tests for Web and Desktop App attachment downloads.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";
import { downloadAppAttachmentInBrowser } from "./appAttachmentDownload.logic";

const fileId = `${"a".repeat(64)}.mp4`;
const downloadUrl = `https://host.example/api/app-files/project/~grant.sig/${fileId}?download=1&name=clip.mp4`;

describe("downloadAppAttachmentInBrowser", () => {
  it("fetches via GET, extracts the server-sanitized RFC 5987 filename, and triggers a Blob download", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(Uint8Array.of(1, 2, 3, 4), {
          status: 200,
          headers: {
            "content-type": "application/octet-stream",
            "content-disposition": `attachment; filename="____01.mp4"; filename*=UTF-8''${encodeURIComponent("镜头01.mp4")}`,
          },
        }),
    );
    const triggerDownload = vi.fn(() => true);

    const status = await downloadAppAttachmentInBrowser({
      id: fileId,
      url: downloadUrl,
      name: "clip.mp4",
      fetch: fetchMock,
      triggerDownload,
    });

    expect(status).toBe("started");
    expect(fetchMock).toHaveBeenCalledWith(
      downloadUrl,
      expect.objectContaining({
        method: "GET",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      }),
    );
    expect(triggerDownload).toHaveBeenCalledTimes(1);
    const [blob, filename] = triggerDownload.mock.calls[0] as unknown as [Blob, string];
    expect(filename).toBe("镜头01.mp4");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(Uint8Array.of(1, 2, 3, 4));

    // Quoted fallback containing a literal "filename*=UTF-8''...;..." must not fool RFC 5987 parsing.
    const trickyName = "filename*=UTF-8''intro;chapter.mp4";
    const trickyTrigger = vi.fn(() => true);
    expect(
      await downloadAppAttachmentInBrowser({
        id: fileId,
        url: downloadUrl,
        name: trickyName,
        fetch: vi.fn<typeof fetch>(
          async () =>
            new Response(Uint8Array.of(5), {
              status: 200,
              headers: {
                "content-disposition": `attachment; filename="${trickyName}"; filename*=UTF-8''${encodeURIComponent(trickyName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
              },
            }),
        ),
        triggerDownload: trickyTrigger,
      }),
    ).toBe("started");
    expect((trickyTrigger.mock.calls[0] as unknown as [Blob, string])[1]).toBe(trickyName);
  });

  it("maps GET 401 to unauthorized, 404 to not_found, and 403 to terminal failed without triggering download", async () => {
    const triggerDownload = vi.fn(() => true);

    expect(
      await downloadAppAttachmentInBrowser({
        id: fileId,
        url: downloadUrl,
        name: "clip.mp4",
        fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: 401 })),
        triggerDownload,
      }),
    ).toBe("unauthorized");

    expect(
      await downloadAppAttachmentInBrowser({
        id: fileId,
        url: downloadUrl,
        name: "clip.mp4",
        fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: 403 })),
        triggerDownload,
      }),
    ).toBe("failed");

    expect(
      await downloadAppAttachmentInBrowser({
        id: fileId,
        url: downloadUrl,
        name: "clip.mp4",
        fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: 404 })),
        triggerDownload,
      }),
    ).toBe("not_found");

    expect(triggerDownload).not.toHaveBeenCalled();
  });

  it("handles server 500, network failure, abort, and download trigger failure", async () => {
    const triggerDownload = vi.fn(() => true);

    expect(
      await downloadAppAttachmentInBrowser({
        id: fileId,
        url: downloadUrl,
        name: "clip.mp4",
        fetch: vi.fn<typeof fetch>(async () => new Response(null, { status: 500 })),
        triggerDownload,
      }),
    ).toBe("failed");

    expect(
      await downloadAppAttachmentInBrowser({
        id: fileId,
        url: downloadUrl,
        name: "clip.mp4",
        fetch: vi.fn<typeof fetch>(async () => {
          throw new TypeError("Failed to fetch");
        }),
        triggerDownload,
      }),
    ).toBe("failed");

    const controller = new AbortController();
    controller.abort();
    expect(
      await downloadAppAttachmentInBrowser({
        id: fileId,
        url: downloadUrl,
        name: "clip.mp4",
        fetch: vi.fn<typeof fetch>(async () => {
          throw new DOMException("Aborted", "AbortError");
        }),
        triggerDownload,
        signal: controller.signal,
      }),
    ).toBe("cancelled");

    expect(
      await downloadAppAttachmentInBrowser({
        id: fileId,
        url: downloadUrl,
        name: "clip.mp4",
        fetch: vi.fn<typeof fetch>(async () => new Response("data", { status: 200 })),
        triggerDownload: () => {
          throw new Error("Download blocked");
        },
      }),
    ).toBe("failed");

    expect(
      await downloadAppAttachmentInBrowser({
        id: fileId,
        url: downloadUrl,
        name: "clip.mp4",
        fetch: vi.fn<typeof fetch>(async () => new Response("data", { status: 200 })),
        triggerDownload: () => false,
      }),
    ).toBe("failed");
  });
});
