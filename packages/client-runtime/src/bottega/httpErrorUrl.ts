/**
 * [INPUT]: A request URL or failure cause used when formatting remote environment HTTP errors.
 * [OUTPUT]: Query-free, credential-free endpoint URLs and cause text safe for error messages.
 * [POS]: Prevents query parameters such as history cursors from leaking into remote HTTP error text.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as HttpClientError from "effect/http/HttpClientError";

const EMBEDDED_HTTP_URL = /https?:\/\/\S+/gi;
const TRAILING_PUNCTUATION = /[)"'`<>.,;:!?]+$/;
const MALFORMED_URL_CREDENTIALS = /^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i;

// Strips query parameters, fragments, and embedded credentials while keeping the endpoint path.
export function sanitizeErrorRequestUrl(requestUrl: string): string {
  try {
    const parsed = new URL(requestUrl);
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    const withoutQuery = requestUrl.split(/[?#]/, 1)[0] ?? requestUrl;
    return withoutQuery.replace(MALFORMED_URL_CREDENTIALS, "$1");
  }
}

// Uses the structured reason tag for Effect HTTP client errors and strips URL queries from other causes.
export function sanitizeErrorCauseText(cause: unknown): string {
  if (HttpClientError.isHttpClientError(cause)) {
    return cause.reason._tag;
  }
  return String(cause).replace(EMBEDDED_HTTP_URL, (match) => {
    const trailing = TRAILING_PUNCTUATION.exec(match)?.[0] ?? "";
    const candidate = trailing.length > 0 ? match.slice(0, -trailing.length) : match;
    return `${sanitizeErrorRequestUrl(candidate)}${trailing}`;
  });
}
