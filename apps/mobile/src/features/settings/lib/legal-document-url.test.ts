import { describe, expect, it } from "vite-plus/test";

// bottega: Check the locale-specific privacy links alongside the navigation allowlist.
import { isLegalDocumentUrl, LEGAL_URL, privacyPolicyUrl } from "./legal-document-url";

describe("isLegalDocumentUrl", () => {
  // bottega: A redirect to an untrusted origin must never leave the reader silently.
  it("opens the working policy directly and accepts its canonical URL", () => {
    expect(LEGAL_URL).toBe("https://www.getbottega.app/privacy-policy/");
    expect(isLegalDocumentUrl(LEGAL_URL + "#network")).toBe(true);
    expect(privacyPolicyUrl("zh")).toBe("https://www.getbottega.app/zh-CN/privacy-policy/");
    expect(isLegalDocumentUrl(privacyPolicyUrl("fr"))).toBe(true);
    expect(privacyPolicyUrl("sv")).toBe(LEGAL_URL);
  });
  it.each([
    "https://example.com/legal",
    "https://www.getbottega.app.evil.example/privacy-policy/",
    "https://www.getbottega.app/legal/",
  ])("rejects a URL outside the legal-document allowlist: %s", (url) => {
    expect(isLegalDocumentUrl(url)).toBe(false);
  });
});
