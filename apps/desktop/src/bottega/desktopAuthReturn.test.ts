/**
 * [INPUT]: resolveDesktopAuthReturnRedirectUrl from desktopAuthReturn.ts.
 * [OUTPUT]: Unit tests for desktop OAuth return page resolution, override handling, and safe fallback.
 * [POS]: Desktop main-process test suite for the branded sign-in return page.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_CLERK_FRONTEND_HOST,
  BOTTEGA_DESKTOP_AUTH_RETURN_URL,
} from "@t3tools/shared/bottega/desktopAuthReturn";
import { describe, expect, it, vi } from "vite-plus/test";
import { resolveDesktopAuthReturnRedirectUrl } from "./desktopAuthReturn.ts";

describe("resolveDesktopAuthReturnRedirectUrl", () => {
  it("routes production Bottega Clerk OAuth through the website return page when reachable", async () => {
    const probeReturnPage = vi.fn(async () => true);
    const resolved = await resolveDesktopAuthReturnRedirectUrl(
      "bottega://app/?__clerk_oauth_attempt=attempt-1",
      {
        clerkFrontendApiHostname: BOTTEGA_CLERK_FRONTEND_HOST,
        overrideBaseUrl: undefined,
        preferredLanguages: ["zh-Hans-CN", "en-US"],
        probeReturnPage,
      },
    );

    expect(probeReturnPage).toHaveBeenCalledWith(BOTTEGA_DESKTOP_AUTH_RETURN_URL);
    expect(resolved).toBe(
      `${BOTTEGA_DESKTOP_AUTH_RETURN_URL}?__clerk_oauth_attempt=attempt-1&lang=zh-CN`,
    );
  });

  it("falls back to the native deep link when the return page is unavailable", async () => {
    const nativeUrl = "bottega://app/?__clerk_oauth_attempt=attempt-2";
    const resolved = await resolveDesktopAuthReturnRedirectUrl(nativeUrl, {
      clerkFrontendApiHostname: BOTTEGA_CLERK_FRONTEND_HOST,
      overrideBaseUrl: undefined,
      preferredLanguages: ["en-US"],
      probeReturnPage: async () => false,
    });

    expect(resolved).toBe(nativeUrl);
  });

  it("keeps the native deep link for non-Bottega Clerk deployments without probing", async () => {
    const probeReturnPage = vi.fn(async () => true);
    const nativeUrl = "bottega://app/?__clerk_oauth_attempt=attempt-3";
    const resolved = await resolveDesktopAuthReturnRedirectUrl(nativeUrl, {
      clerkFrontendApiHostname: "clerk.selfhosted.example",
      overrideBaseUrl: undefined,
      preferredLanguages: ["en-US"],
      probeReturnPage,
    });

    expect(probeReturnPage).not.toHaveBeenCalled();
    expect(resolved).toBe(nativeUrl);
  });

  it("supports an explicit local loopback override for development verification", async () => {
    const probeReturnPage = vi.fn(async () => false);
    const resolved = await resolveDesktopAuthReturnRedirectUrl(
      "bottega-dev://app/?__clerk_oauth_attempt=attempt-4",
      {
        clerkFrontendApiHostname: undefined,
        overrideBaseUrl: "http://127.0.0.1:3000/auth/desktop/",
        preferredLanguages: ["zh-CN"],
        probeReturnPage,
      },
    );

    expect(probeReturnPage).not.toHaveBeenCalled();
    expect(resolved).toBe(
      "http://127.0.0.1:3000/auth/desktop/?__clerk_oauth_attempt=attempt-4&app=bottega-dev&lang=zh-CN",
    );
  });
});
