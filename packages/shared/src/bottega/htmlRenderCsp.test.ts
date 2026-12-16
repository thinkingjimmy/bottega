/**
 * [INPUT]: Sample self-contained and externally linked HTML render documents.
 * [OUTPUT]: Unit tests for `htmlRenderNeedsIndependentCsp`.
 * [POS]: Ensures self-contained pages keep fast srcDoc caching while pages needing `/api/assets/*`'s sandbox-only CSP fall back cleanly.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import { injectHtmlRenderBootstrap } from "../htmlRender.ts";
import { htmlRenderNeedsIndependentCsp } from "./htmlRenderCsp.ts";

describe("htmlRenderNeedsIndependentCsp", () => {
  it("allows self-contained HTML renders with bootstrap, inline code, data URIs, and remote images/fetch", () => {
    const html = injectHtmlRenderBootstrap(`<!doctype html>
<html>
  <head>
    <style>
      body { background: var(--background); font-family: var(--font-sans); }
      @font-face { font-family: "Embedded"; src: url("data:font/woff2;base64,AAAA"); }
    </style>
    <!-- <script src="https://cdn.example.com/commented-out.js"></script> -->
  </head>
  <body>
    <img src="https://example.com/photo.png" alt="remote image" />
    <img src="data:image/png;base64,iVBORw0KGgo=" alt="inline image" />
    <form onsubmit="event.preventDefault()"><input name="q" /></form>
    <script>
      const canvas = document.createElement("canvas");
      fetch("https://api.example.com/data.json").catch(() => {});
    </script>
  </body>
</html>`);

    expect(htmlRenderNeedsIndependentCsp(html)).toBe(false);
  });

  it("detects external scripts, stylesheets, fonts, eval, workers, and external form actions", () => {
    const cases = [
      `<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>`,
      `<script type="importmap">{"imports":{"three":"https://esm.sh/three"}}</script>`,
      `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">`,
      `<style>@import url("https://cdn.example.com/reset.css");</style>`,
      `<style>@font-face { font-family: "Web"; src: url("https://cdn.example.com/font.woff2"); }</style>`,
      `<script>new FontFace("Web", "url(https://cdn.example.com/font.woff2)");</script>`,
      `<script type="module">import Chart from "https://esm.sh/chart.js";</script>`,
      `<script>import("https://esm.sh/d3");</script>`,
      `<script>const s = document.createElement("script"); s.src = "https://cdn.example.com/x.js";</script>`,
      `<script>eval("1 + 1");</script>`,
      `<script>const fn = new Function("return 1");</script>`,
      `<script>new Worker("https://cdn.example.com/worker.js");</script>`,
      `<form action="https://example.com/submit"></form>`,
    ];

    for (const html of cases) {
      expect(htmlRenderNeedsIndependentCsp(html), html).toBe(true);
    }
  });
});
