/**
 * [INPUT]: Raw HTML render document text.
 * [OUTPUT]: Pure predicate detecting HTML renders that need `/api/assets/*`'s sandbox-only CSP instead of inheriting the desktop shell's stricter CSP via `srcDoc`.
 * [POS]: Shared between server (`assets.readInlineHtml`) and web client (`htmlRenderLoader` / `htmlRenderCache`) so non-self-contained pages stay on independently served signed URLs without weakening Electron's CSP.
 * [PROTOCOL]: Update this header when making changes.
 */

const HTML_COMMENT = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))/g;

// Patterns restricted by `makeDesktopContentSecurityPolicy` (`script-src`, `style-src`, `font-src`,
// `worker-src`, `form-action`) that still work under `/api/assets/*`'s sandbox-only CSP.
const INDEPENDENT_CSP_PATTERNS: ReadonlyArray<RegExp> = [
  // External or data: scripts (inline <script> without src is allowed by 'unsafe-inline').
  /<script\b[^>]*\bsrc\s*=/i,
  // Import maps commonly resolve bare ES module specifiers to remote CDN URLs.
  /<script\b[^>]*\btype\s*=\s*["']?importmap\b/i,
  // External stylesheets, preloads, modulepreloads, or font links (icon links are inert in frames).
  /<link\b(?![^>]*\brel\s*=\s*["']?(?:shortcut\s+icon|icon|apple-touch-icon)\b)[^>]*\bhref\s*=/i,
  // CSS @import rules (external stylesheets blocked by style-src 'self' 'unsafe-inline').
  /@import\b/i,
  // External @font-face sources (font-src allows only 'self', app scheme, and data:).
  /@font-face\s*\{[^}]*url\s*\(\s*(?:"(?!data:)|'(?!data:)|(?!["']|data:))/i,
  // Programmatic FontFace loading from remote URLs.
  /\bnew\s+FontFace\s*\(/,
  // Remote, data:, or blob: ES module static/dynamic imports.
  /\b(?:from|import)\s*["'`](?:https?:|\/\/|data:|blob:)/i,
  /\bimport\s*\(\s*["'`](?:https?:|\/\/|data:|blob:)/i,
  // Runtime injection of <script> or <link> elements.
  /\bcreateElement\s*\(\s*["'`](?:script|link)["'`]\s*\)/i,
  // Dynamic code evaluation (Electron script-src omits 'unsafe-eval').
  /\beval\s*\(/,
  /\bnew\s+Function\b/,
  // External workers and importScripts (worker-src allows only 'self' and blob:).
  /\bimportScripts\s*\(/,
  /\bnew\s+(?:Shared)?Worker\s*\(\s*["'`](?:https?:|\/\/|data:)/i,
  // External form submission targets (Electron sets form-action 'self').
  /<form\b[^>]*\baction\s*=\s*["']?(?:https?:|\/\/)/i,
];

/**
 * Returns true when an HTML render references external scripts, styles, fonts, workers, eval, or
 * form actions that the packaged desktop shell's CSP would block inside an `about:srcdoc` frame.
 */
export function htmlRenderNeedsIndependentCsp(html: string): boolean {
  const withoutComments = html.replace(HTML_COMMENT, " ");
  return INDEPENDENT_CSP_PATTERNS.some((pattern) => pattern.test(withoutComments));
}
