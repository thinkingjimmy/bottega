/**
 * [INPUT]: Plain Markdown text and the host's drive path support.
 * [OUTPUT]: A Markdown precheck and source-ordered matches for file paths and bare artifact links.
 * [POS]: Shared by the web and native prose passes, which already skip code and link labels.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseOpenArtifactHref } from "@t3tools/contracts/bottega";
import { absoluteFilePathMatches } from "../markdownLinks.ts";

const bareArtifact =
  /(?<![\w./:=@?#&%+-])open-artifacts?:\/\/artifact\/art_[0-9a-z]+(?=$|[\s,;:!'")\]}，。；：、！？…）】」』]|\.(?![\w./]))/gu;

// Emphasis and other markup can touch the URL until the parser separates the text nodes.
export function mayHaveProseLinks(markdown: string, windowsDrivePaths: boolean) {
  return (
    markdown.includes("open-artifact") ||
    absoluteFilePathMatches(markdown, windowsDrivePaths, true).length > 0
  );
}

export function proseLinkMatches(text: string, windowsDrivePaths?: boolean) {
  const matches = absoluteFilePathMatches(text, windowsDrivePaths);
  if (!text.includes("open-artifact")) return matches;
  for (const { 0: path, index } of text.matchAll(bareArtifact)) {
    if (parseOpenArtifactHref(path)) {
      matches.push({ index, path, href: path, isDrivePath: false });
    }
  }
  return matches.sort((a, b) => a.index - b.index);
}
