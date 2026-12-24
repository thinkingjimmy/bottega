import { ORCHESTRATION_PROTOCOL_HEADER } from "@t3tools/contracts/environment";

// bottega: App attachment routes serve HEAD and Range requests and expose Content-Disposition for cross-origin downloads.
export const browserApiCorsAllowedMethods = ["GET", "HEAD", "POST", "OPTIONS"] as const;
export const browserApiCorsAllowedHeaders = [
  "authorization",
  "b3",
  "traceparent",
  "content-type",
  "content-encoding",
  "dpop",
  "if-none-match",
  "if-modified-since",
  // Disk-image previews probe with a suffix range (`bytes=-512`), which is not CORS-safelisted.
  "range",
  ORCHESTRATION_PROTOCOL_HEADER,
] as const;
export const browserApiCorsExposedHeaders = [
  "etag",
  "content-disposition",
  "content-range",
  "content-encoding",
] as const;

export const DESKTOP_RENDERER_ORIGINS = ["bottega://app", "bottega-dev://app"] as const;

/** MCP refuses every browser Origin with 403, so the browser CORS layer must not answer for it. */
export const MCP_HTTP_PATH = "/mcp";
