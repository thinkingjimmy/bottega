import { describe, expect, it } from "vite-plus/test";

import {
  clerkFrontendApiHostnameFromPublishableKey,
  clerkFrontendApiUrlFromPublishableKey,
  // bottega: The relay needs the authenticated login to distinguish later sign-ins.
  relayClerkTokenOptions,
} from "./relayAuth.ts";

const clerkPublishableKey = (hostname: string): string => `pk_test_${btoa(`${hostname}$`)}`;

describe("Clerk relay auth", () => {
  // bottega: Asking for a named JWT template drops the session id on every client.
  it("uses the current session for login-aware relays and preserves named deployments", () => {
    expect(relayClerkTokenOptions("@session")).toEqual({ skipCache: true });
    expect(relayClerkTokenOptions("custom-relay")).toEqual({
      template: "custom-relay",
      skipCache: true,
    });
  });

  it("derives a custom Frontend API hostname from a Clerk publishable key", () => {
    expect(clerkFrontendApiHostnameFromPublishableKey(clerkPublishableKey("clerk.t3.codes"))).toBe(
      "clerk.t3.codes",
    );
    expect(clerkFrontendApiUrlFromPublishableKey(clerkPublishableKey("clerk.t3.codes"))).toBe(
      "https://clerk.t3.codes",
    );
  });
});
