/**
 * [INPUT]: The desktop launch or the private Data PDF worker switch.
 * [OUTPUT]: The normal desktop bootstrap or the one-shot render entry point.
 * [POS]: Runs before the desktop application and its profile initialize.
 * [PROTOCOL]: Update this header when making changes.
 */

// bottega: The Data PDF helper has its own temporary profile and skips regular startup.
if (process.argv.length === 2 && process.argv[1] === "--bottega-artifact-data-pdf") {
  require("./app/OpenArtifactPdfWorker.cjs");
} else {
  require("./compileCache.cjs");
  require("./main.cjs");
}
