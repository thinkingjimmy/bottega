/**
 * [INPUT]: Canonical and alias Bottega action URIs, streaming markdown prefixes, and standalone/inline markdown samples.
 * [OUTPUT]: Unit test coverage for `parseBottegaActionHref`, `formatBottegaActionHref`, `maskStreamingBottegaActionMarkdown`, and `splitBottegaActionMarkdown`.
 * [POS]: Shared parser verification suite for Web, Desktop, Mobile, and Server action-card URL handling.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  formatBottegaActionHref,
  maskStreamingBottegaActionMarkdown,
  parseBottegaActionHref,
  splitBottegaActionMarkdown,
} from "./actionLinks.ts";

describe("parseBottegaActionHref", () => {
  it("parses canonical http://bottega.localhost/action/<id> URIs", () => {
    expect(parseBottegaActionHref("http://bottega.localhost/action/act_01jf8k2m9p01")).toEqual({
      actionId: "act_01jf8k2m9p01",
      format: "canonical",
    });
    expect(formatBottegaActionHref("act_01jf8k2m9p01")).toBe(
      "http://bottega.localhost/action/act_01jf8k2m9p01",
    );
  });

  it("parses chat compatibility alias bottega-action://<id> URIs", () => {
    expect(parseBottegaActionHref("bottega-action://act_01jf8k2m9p01")).toEqual({
      actionId: "act_01jf8k2m9p01",
      format: "alias",
    });
  });

  it("rejects query strings, fragments, ports, userinfo, wrong hosts, https, and malformed IDs", () => {
    const rejected = [
      "https://bottega.localhost/action/act_01jf8k2m9p",
      "http://bottega.localhost:8080/action/act_01jf8k2m9p",
      "http://user@bottega.localhost/action/act_01jf8k2m9p",
      "http://bottega.localhost/action/act_01jf8k2m9p?x=1",
      "http://bottega.localhost/action/act_01jf8k2m9p#hash",
      "http://bottega.localhost/action/act_01jf8k2m9p/extra",
      "http://bottega.localhost/other/act_01jf8k2m9p",
      "http://evil.localhost/action/act_01jf8k2m9p",
      "bottega-action://act_01jf8k2m9p?foo=bar",
      "bottega-action://act_01jf8k2m9p#frag",
      "bottega-action://act_01jf8k2m9p/extra",
      "bottega-action://NOT_VALID_UPPER",
      "http://bottega.localhost/action/short",
      "http://bottega.localhost/action/act_bad!",
      "javascript:alert(1)",
      "",
    ];
    for (const href of rejected) {
      expect(parseBottegaActionHref(href), href).toBeNull();
    }
  });
});

describe("maskStreamingBottegaActionMarkdown", () => {
  it("masks incomplete trailing canonical and alias action links without flashing raw URI tails", () => {
    expect(
      maskStreamingBottegaActionMarkdown(
        "Summary done.\n\n[Forward alert](http://bottega.localhost/action/act_01jf",
      ),
    ).toBe("Summary done.\n\nForward alert");

    expect(
      maskStreamingBottegaActionMarkdown("Next step:\n[Retry build](bottega-action://act_01"),
    ).toBe("Next step:\nRetry build");
  });

  it("leaves closed action links, ordinary URLs, and code fences untouched", () => {
    const closed = "[Forward alert](http://bottega.localhost/action/act_01jf8k2m9p01)";
    expect(maskStreamingBottegaActionMarkdown(closed)).toBe(closed);

    const ordinary = "[Docs](https://example.com/guide";
    expect(maskStreamingBottegaActionMarkdown(ordinary)).toBe(ordinary);

    const inCodeFence = "```md\n[Forward alert](http://bottega.localhost/action/act_01jf";
    expect(maskStreamingBottegaActionMarkdown(inCodeFence)).toBe(inCodeFence);
  });
});

describe("splitBottegaActionMarkdown", () => {
  it("extracts standalone action link paragraphs (1 or 2 links) with exact sourceOffset", () => {
    const input = [
      "Morning summary is ready.",
      "",
      "[Inspect thread](http://bottega.localhost/action/act_111111111111)",
      "",
      "Follow-up options:",
      "",
      "[Reply](bottega-action://act_222222222222) · [Open doc](http://bottega.localhost/action/act_333333333333)",
    ].join("\n");

    const segments = splitBottegaActionMarkdown(input);
    expect(segments).toEqual([
      {
        kind: "markdown",
        markdown: "Morning summary is ready.\n\n",
        sourceOffset: 0,
      },
      {
        kind: "action-card",
        actionId: "act_111111111111",
        fallbackLabel: "Inspect thread",
        href: "http://bottega.localhost/action/act_111111111111",
        sourceOffset: input.indexOf("[Inspect thread]"),
      },
      {
        kind: "markdown",
        markdown: "\nFollow-up options:\n\n",
        sourceOffset: input.indexOf("\nFollow-up options:"),
      },
      {
        kind: "action-card",
        actionId: "act_222222222222",
        fallbackLabel: "Reply",
        href: "bottega-action://act_222222222222",
        sourceOffset: input.indexOf("[Reply]"),
      },
      {
        kind: "action-card",
        actionId: "act_333333333333",
        fallbackLabel: "Open doc",
        href: "http://bottega.localhost/action/act_333333333333",
        sourceOffset: input.indexOf("[Open doc]"),
      },
    ]);
  });

  it("keeps inline prose links, 3+ link rows, and fenced code blocks as markdown", () => {
    const inline =
      "Check [this action](http://bottega.localhost/action/act_111111111111) before shipping.";
    expect(splitBottegaActionMarkdown(inline)).toEqual([
      { kind: "markdown", markdown: inline, sourceOffset: 0 },
    ]);

    const fenced = "```markdown\n[Action](http://bottega.localhost/action/act_111111111111)\n```";
    expect(splitBottegaActionMarkdown(fenced)).toEqual([
      { kind: "markdown", markdown: fenced, sourceOffset: 0 },
    ]);

    const threeLinks =
      "[A](http://bottega.localhost/action/act_111111111111) [B](http://bottega.localhost/action/act_222222222222) [C](http://bottega.localhost/action/act_333333333333)";
    expect(splitBottegaActionMarkdown(threeLinks)).toEqual([
      { kind: "markdown", markdown: threeLinks, sourceOffset: 0 },
    ]);
  });
});
