/**
 * [INPUT]: Candidate anchor attributes, document URLs, signed asset URLs, and bridge handshake payloads.
 * [OUTPUT]: Unit tests for resolveFilePreviewExternalLink, appendFilePreviewFrameParam, and handshake helpers.
 * [POS]: Verifies external link filtering, protocol rejections, and frame parameter behavior at the pure-logic layer.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import {
  appendFilePreviewFrameParam,
  FILE_PREVIEW_ENABLE_LINKS_METHOD,
  FILE_PREVIEW_LINKS_READY_METHOD,
  filePreviewEnableLinksMessage,
  isFilePreviewLinksReady,
  resolveFilePreviewExternalLink,
} from "./filePreviewLinks.ts";

const WORKSPACE_PAGE = "http://127.0.0.1:3773/api/assets/signed-token/report.html?file-revision=1";

describe("resolveFilePreviewExternalLink", () => {
  it("resolves external http(s) links from workspace HTTP previews and blob previews", () => {
    expect(
      resolveFilePreviewExternalLink({
        href: "https://example.com/brief#summary",
        download: false,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      }),
    ).toBe("https://example.com/brief#summary");

    expect(
      resolveFilePreviewExternalLink({
        href: "  http://127.0.0.1:3000/dashboard?tab=1  ",
        download: false,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      }),
    ).toBe("http://127.0.0.1:3000/dashboard?tab=1");

    expect(
      resolveFilePreviewExternalLink({
        href: "//docs.example.com/guide",
        download: false,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      }),
    ).toBe("http://docs.example.com/guide");

    const blobPage = "blob:http://localhost:5173/1234-5678";
    expect(
      resolveFilePreviewExternalLink({
        href: "https://example.com/from-blob",
        download: false,
        baseURI: blobPage,
        locationHref: blobPage,
      }),
    ).toBe("https://example.com/from-blob");

    expect(
      resolveFilePreviewExternalLink({
        href: "http://localhost:5173/external-from-blob",
        download: false,
        baseURI: blobPage,
        locationHref: blobPage,
      }),
    ).toBe("http://localhost:5173/external-from-blob");
  });

  it("ignores hash anchors, empty hrefs, download links, and same-origin workspace navigations", () => {
    for (const candidate of [
      {
        href: "#section-2",
        download: false,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      },
      {
        href: "  #section-2",
        download: false,
        baseURI: "https://example.com/base/",
        locationHref: WORKSPACE_PAGE,
      },
      {
        href: "",
        download: false,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      },
      {
        href: "   ",
        download: false,
        baseURI: "https://example.com/base/",
        locationHref: WORKSPACE_PAGE,
      },
      {
        href: null,
        download: false,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      },
      {
        href: "https://example.com/report.csv",
        download: true,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      },
      {
        href: "./other.html",
        download: false,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      },
      {
        href: "sub/page.html?x=1#top",
        download: false,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      },
      {
        href: "http://127.0.0.1:3773/api/assets/signed-token/report.html#chapter-2",
        download: false,
        baseURI: WORKSPACE_PAGE,
        locationHref: WORKSPACE_PAGE,
      },
    ]) {
      expect(resolveFilePreviewExternalLink(candidate)).toBeNull();
    }
  });

  it("rejects non-http(s) schemes and malformed URLs", () => {
    for (const href of [
      "javascript:alert(1)",
      "mailto:user@example.com",
      "tel:+15551234567",
      "file:///etc/passwd",
      "data:text/html,<script>alert(1)</script>",
      "blob:https://example.com/1234",
      "ftp://example.com/file.zip",
      "http://[invalid",
    ]) {
      expect(
        resolveFilePreviewExternalLink({
          href,
          download: false,
          baseURI: WORKSPACE_PAGE,
          locationHref: WORKSPACE_PAGE,
        }),
        href,
      ).toBeNull();
    }
  });
});

describe("appendFilePreviewFrameParam", () => {
  it("appends the preview query flag only to signed /api/assets URLs without disturbing hashes or existing params", () => {
    expect(appendFilePreviewFrameParam("/api/assets/tok/report.html")).toBe(
      "/api/assets/tok/report.html?t3-file-preview=1",
    );
    expect(
      appendFilePreviewFrameParam(
        "http://127.0.0.1:3773/api/assets/tok/report.html?file-revision=1#top",
      ),
    ).toBe(
      "http://127.0.0.1:3773/api/assets/tok/report.html?file-revision=1&t3-file-preview=1#top",
    );
    expect(appendFilePreviewFrameParam("/api/assets/tok/report.html?t3-file-preview=1")).toBe(
      "/api/assets/tok/report.html?t3-file-preview=1",
    );
    expect(appendFilePreviewFrameParam("blob:http://localhost:5173/1234")).toBe(
      "blob:http://localhost:5173/1234",
    );
    expect(appendFilePreviewFrameParam("data:text/html,<h1>Hi</h1>")).toBe(
      "data:text/html,<h1>Hi</h1>",
    );
    expect(appendFilePreviewFrameParam("https://example.com/page.html")).toBe(
      "https://example.com/page.html",
    );
  });
});

describe("file preview link handshake messages", () => {
  it("builds the enable message and recognizes valid ready notifications", () => {
    expect(filePreviewEnableLinksMessage()).toEqual({
      jsonrpc: "2.0",
      method: FILE_PREVIEW_ENABLE_LINKS_METHOD,
    });
    expect(
      isFilePreviewLinksReady({ jsonrpc: "2.0", method: FILE_PREVIEW_LINKS_READY_METHOD }),
    ).toBe(true);
    expect(isFilePreviewLinksReady({ jsonrpc: "2.0", method: "other" })).toBe(false);
    expect(isFilePreviewLinksReady(null)).toBe(false);
  });
});
