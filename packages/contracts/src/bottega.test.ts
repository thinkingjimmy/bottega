/**
 * [INPUT]: Chat links from Open Artifact tools, older replies, and unrelated websites.
 * [OUTPUT]: Coverage for the boundary between in-app artifacts and ordinary links.
 * [POS]: Shared URL contract tests for chat clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { openArtifactHref, parseOpenArtifactLink } from "./bottega.ts";

it("identifies artifact links independently of the local preview port", () => {
  const id = "art_0123456789";
  for (const href of [
    openArtifactHref(id),
    `open-artifacts://artifact/${id}`,
    `http://127.0.0.1:41234/a/${id}`,
    `http://127.0.0.1:41234/a/${id}#f4544e4f-06a4`,
    `http://127.0.0.1:41234/a/${id}#page=Sheet1`,
    `http://127.0.0.1:41234/a/${id}#slide-~front`,
    `http://127.0.0.1:41234/a/${id}#element=canvas`,
    `http://localhost:1234/a/${id}/`,
    `http://[::1]:9010/a/${id}?panel=export`,
  ]) {
    expect(parseOpenArtifactLink(href)).toBe(id);
  }
  for (const href of [
    "open-artifact://type/docs",
    "open-artifact://artifact/art_short",
    `https://example.com/a/${id}`,
    `http://127.0.0.1:3000@other.example/a/${id}`,
    `http://localhost.example:3000/a/${id}`,
    `http://localhost:3000/a/${id}/copy`,
    `http://localhost:3000/a/${id}?redirect=elsewhere`,
    `http://localhost:3000/docs/../a/${id}`,
    `http://localhost:65536/a/${id}`,
    "http://localhost:3000/",
  ]) {
    expect(parseOpenArtifactLink(href)).toBeNull();
  }
});
