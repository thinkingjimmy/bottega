/**
 * [INPUT]: Pure helpers from desktopAuthReturn.ts.
 * [OUTPUT]: Unit tests covering desktop OAuth return URL rewriting, locale mapping, and strict open-redirect-safe handoff parsing.
 * [POS]: Shared test suite for the desktop sign-in browser return page contract.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import {
  BOTTEGA_DESKTOP_AUTH_RETURN_URL,
  buildDesktopAuthReturnUrl,
  normalizeDesktopAuthReturnBaseUrl,
  parseDesktopAuthHandoff,
  resolveDesktopAuthReturnLocale,
} from "./desktopAuthReturn.ts";

describe("desktopAuthReturn", () => {
  it("maps OS and app language tags to the supported website locales", () => {
    expect(resolveDesktopAuthReturnLocale(["zh-Hans-CN", "en-US"])).toBe("zh-CN");
    expect(resolveDesktopAuthReturnLocale(["zh_TW"])).toBe("zh-CN");
    expect(resolveDesktopAuthReturnLocale(["ja-JP"])).toBe("ja");
    expect(resolveDesktopAuthReturnLocale(["fr-CA"])).toBe("fr");
    expect(resolveDesktopAuthReturnLocale(["es-419"])).toBe("es");
    expect(resolveDesktopAuthReturnLocale(["de-DE", "en-GB"])).toBe("en");
    expect(resolveDesktopAuthReturnLocale([null, undefined, ""])).toBe("en");
  });

  it("rewrites production and development Clerk Electron redirects into the website return URL", () => {
    expect(
      buildDesktopAuthReturnUrl("bottega://app/?__clerk_oauth_attempt=attempt-123", {
        locale: "zh-CN",
      }),
    ).toBe(`${BOTTEGA_DESKTOP_AUTH_RETURN_URL}?__clerk_oauth_attempt=attempt-123&lang=zh-CN`);

    expect(
      buildDesktopAuthReturnUrl("bottega://app/?__clerk_oauth_attempt=attempt-123", {
        locale: "en",
      }),
    ).toBe(`${BOTTEGA_DESKTOP_AUTH_RETURN_URL}?__clerk_oauth_attempt=attempt-123`);

    expect(
      buildDesktopAuthReturnUrl("bottega-dev://app/?__clerk_oauth_attempt=attempt-456", {
        locale: "ja",
      }),
    ).toBe(
      `${BOTTEGA_DESKTOP_AUTH_RETURN_URL}?__clerk_oauth_attempt=attempt-456&app=bottega-dev&lang=ja`,
    );
  });

  it("rejects unexpected schemes, hosts, paths, missing attempt IDs, and unsafe base URLs", () => {
    expect(buildDesktopAuthReturnUrl("https://evil.example/?__clerk_oauth_attempt=1")).toBeNull();
    expect(buildDesktopAuthReturnUrl("bottega://other/?__clerk_oauth_attempt=1")).toBeNull();
    expect(buildDesktopAuthReturnUrl("bottega://app/extra?__clerk_oauth_attempt=1")).toBeNull();
    expect(buildDesktopAuthReturnUrl("bottega://app/")).toBeNull();
    expect(
      buildDesktopAuthReturnUrl("bottega://app/?__clerk_oauth_attempt=1", {
        baseUrl: "http://evil.example/auth/desktop/",
      }),
    ).toBeNull();
    expect(
      buildDesktopAuthReturnUrl("bottega://app/?__clerk_oauth_attempt=1", {
        baseUrl: "javascript:alert(1)",
      }),
    ).toBeNull();
    expect(
      normalizeDesktopAuthReturnBaseUrl("http://127.0.0.1:3000/auth/desktop/?ignored=1#hash")?.href,
    ).toBe("http://127.0.0.1:3000/auth/desktop/");
  });

  it("parses website return query parameters into a strictly pinned desktop deep link", () => {
    const handoff = parseDesktopAuthHandoff(
      "?__clerk_oauth_attempt=attempt-1&rotating_token_nonce=nonce-9&app=bottega-dev&lang=zh-CN",
    );
    expect(handoff).toEqual({
      scheme: "bottega-dev",
      locale: "zh-CN",
      callbackUrl:
        "bottega-dev://app/?__clerk_oauth_attempt=attempt-1&rotating_token_nonce=nonce-9",
      openAppUrl: "bottega-dev://app/",
      hasCallbackParams: true,
      failed: false,
    });
  });

  it("clamps untrusted app schemes and languages to safe defaults", () => {
    const handoff = parseDesktopAuthHandoff(
      "?app=javascript&lang=../../etc&__clerk_status=failed&__clerk_error_code=oauth_access_denied",
    );
    expect(handoff).toEqual({
      scheme: "bottega",
      locale: null,
      callbackUrl: "bottega://app/?__clerk_status=failed&__clerk_error_code=oauth_access_denied",
      openAppUrl: "bottega://app/",
      hasCallbackParams: true,
      failed: true,
    });

    const direct = parseDesktopAuthHandoff("");
    expect(direct).toEqual({
      scheme: "bottega",
      locale: null,
      callbackUrl: "bottega://app/",
      openAppUrl: "bottega://app/",
      hasCallbackParams: false,
      failed: false,
    });
  });
});
