/**
 * [INPUT]: Cached inline HTML document bytes, active HtmlRenderTheme, scroll containment, and fullscreen flag.
 * [OUTPUT]: Sandboxed `srcDoc` HTML string preserving initial theme before paint, scroll containment, and Escape forwarding.
 * [POS]: Eliminates app-origin blob URLs while keeping identical behavior to signed asset iframe URLs.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  HTML_RENDER_CONTAIN_SCROLL_FRAGMENT,
  HTML_RENDER_ESCAPE_SCRIPT,
  HTML_RENDER_SELECTION_SCRIPT,
  htmlRenderThemeFragment,
  type HtmlRenderTheme,
} from "@t3tools/shared/htmlRender";

function insertHeadScript(html: string, script: string): string {
  const scan = html.replace(/<!--(?:-?>|[\s\S]*?(?:--!?>|$))/g, (match) =>
    " ".repeat(match.length),
  );
  const headOpen = /<head(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?>/i.exec(scan);
  if (headOpen !== null) {
    const at = headOpen.index + headOpen[0].length;
    return html.slice(0, at) + script + html.slice(at);
  }
  const htmlOpen = /<html(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?>/i.exec(scan);
  if (htmlOpen !== null) {
    const at = htmlOpen.index + htmlOpen[0].length;
    return `${html.slice(0, at)}<head>${script}</head>${html.slice(at)}`;
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(scan);
  if (doctype !== null) {
    const at = doctype[0].length;
    return `${html.slice(0, at)}<head>${script}</head>${html.slice(at)}`;
  }
  return `${script}${html}`;
}

/**
 * Seeds `location.hash` before the persisted HTML render bootstrap runs so `about:srcdoc`
 * applies the exact initial theme and `containScroll` behavior before first paint, and appends
 * `HTML_RENDER_ESCAPE_SCRIPT` for fullscreen dialogs.
 */
export function prepareHtmlRenderSrcDoc(
  html: string,
  options: {
    readonly theme: HtmlRenderTheme;
    readonly containScroll?: boolean | undefined;
    readonly fullscreen?: boolean | undefined;
    readonly selection?: boolean | undefined;
  },
): string {
  const fragment = `${htmlRenderThemeFragment(options.theme)}${options.containScroll ? HTML_RENDER_CONTAIN_SCROLL_FRAGMENT : ""}`;
  const escapedFragment = JSON.stringify(fragment).replace(/</g, "\\u003c");
  const hashInitScript = `<script>try{location.hash=${escapedFragment};}catch(e){}</script>`;
  const prepared = insertHeadScript(html, hashInitScript);
  const trailingScripts = `${options.fullscreen ? HTML_RENDER_ESCAPE_SCRIPT : ""}${options.selection ? HTML_RENDER_SELECTION_SCRIPT : ""}`;
  return trailingScripts ? `${prepared}${trailingScripts}` : prepared;
}
