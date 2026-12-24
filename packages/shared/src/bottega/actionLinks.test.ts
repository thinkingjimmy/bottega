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

  it("rejects query strings, fragments, ports (including :80), path normalization, userinfo, wrong hosts, https, and malformed IDs", () => {
    const validId = "act_01jf8k2m9p01";
    const rejected = [
      `https://bottega.localhost/action/${validId}`,
      `http://bottega.localhost:80/action/${validId}`,
      `http://bottega.localhost:8080/action/${validId}`,
      `http://bottega.localhost/foo/../action/${validId}`,
      `http://bottega.localhost/./action/${validId}`,
      `http://user@bottega.localhost/action/${validId}`,
      `http://bottega.localhost/action/${validId}?x=1`,
      `http://bottega.localhost/action/${validId}#hash`,
      `http://bottega.localhost/action/${validId}/extra`,
      `http://bottega.localhost/other/${validId}`,
      `http://evil.localhost/action/${validId}`,
      `bottega-action://${validId}?foo=bar`,
      `bottega-action://${validId}#frag`,
      `bottega-action://${validId}/extra`,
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

    const quotedLineInsideTildeFence =
      "~~~md\n> ~~~\n[Forward alert](http://bottega.localhost/action/act_01jf";
    expect(maskStreamingBottegaActionMarkdown(quotedLineInsideTildeFence)).toBe(
      quotedLineInsideTildeFence,
    );

    const spaceTabIndented = " \t[Forward alert](http://bottega.localhost/action/act_01jf";
    expect(maskStreamingBottegaActionMarkdown(spaceTabIndented)).toBe(spaceTabIndented);

    const nestedQuotedTabFence =
      ">\t> ~~~md\n>\t> [Forward alert](http://bottega.localhost/action/act_01jf";
    expect(maskStreamingBottegaActionMarkdown(nestedQuotedTabFence)).toBe(nestedQuotedTabFence);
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

  it("keeps inline prose links, 3+ link rows, fenced code, indented code, and blockquoted fenced code as markdown", () => {
    const inline =
      "Check [this action](http://bottega.localhost/action/act_111111111111) before shipping.";
    expect(splitBottegaActionMarkdown(inline)).toEqual([
      { kind: "markdown", markdown: inline, sourceOffset: 0 },
    ]);

    const fenced = "```markdown\n[Action](http://bottega.localhost/action/act_111111111111)\n```";
    expect(splitBottegaActionMarkdown(fenced)).toEqual([
      { kind: "markdown", markdown: fenced, sourceOffset: 0 },
    ]);

    const indentedCode =
      "Example:\n\n    [Action](http://bottega.localhost/action/act_111111111111)";
    expect(splitBottegaActionMarkdown(indentedCode)).toEqual([
      { kind: "markdown", markdown: indentedCode, sourceOffset: 0 },
    ]);

    const blockquotedFenced =
      "> ```markdown\n> [Action](http://bottega.localhost/action/act_111111111111)\n> ```";
    expect(splitBottegaActionMarkdown(blockquotedFenced)).toEqual([
      { kind: "markdown", markdown: blockquotedFenced, sourceOffset: 0 },
    ]);

    const quotedFenceInsideOrdinaryFence = [
      "~~~md",
      "> ~~~",
      "[Action](http://bottega.localhost/action/act_111111111111)",
      "~~~",
    ].join("\n");
    expect(splitBottegaActionMarkdown(quotedFenceInsideOrdinaryFence)).toEqual([
      { kind: "markdown", markdown: quotedFenceInsideOrdinaryFence, sourceOffset: 0 },
    ]);

    const spaceTabIndentedCode =
      "Example:\n\n \t[Action](http://bottega.localhost/action/act_111111111111)";
    expect(splitBottegaActionMarkdown(spaceTabIndentedCode)).toEqual([
      { kind: "markdown", markdown: spaceTabIndentedCode, sourceOffset: 0 },
    ]);

    const nestedQuotedTabFence = [
      ">\t> ~~~md",
      ">\t> [Action](http://bottega.localhost/action/act_111111111111)",
      ">\t> ~~~",
    ].join("\n");
    expect(splitBottegaActionMarkdown(nestedQuotedTabFence)).toEqual([
      { kind: "markdown", markdown: nestedQuotedTabFence, sourceOffset: 0 },
    ]);

    // `>\t[Action](...)` keeps raw string offset (2) separate from expanded tab indentation.
    const quotedTabAction = ">\t[Action](http://bottega.localhost/action/act_111111111111)";
    expect(splitBottegaActionMarkdown(quotedTabAction)).toEqual([
      {
        kind: "action-card",
        actionId: "act_111111111111",
        fallbackLabel: "Action",
        href: "http://bottega.localhost/action/act_111111111111",
        sourceOffset: 2,
      },
    ]);

    const threeLinks =
      "[A](http://bottega.localhost/action/act_111111111111) [B](http://bottega.localhost/action/act_222222222222) [C](http://bottega.localhost/action/act_333333333333)";
    expect(splitBottegaActionMarkdown(threeLinks)).toEqual([
      { kind: "markdown", markdown: threeLinks, sourceOffset: 0 },
    ]);
  });
});
