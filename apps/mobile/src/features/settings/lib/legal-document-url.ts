// bottega: Use the canonical policy origin so navigation stays in the private reader.
const DEFAULT_MARKETING_SITE_URL = "https://www.getbottega.app";

function resolveMarketingSiteUrl(override: string | undefined): URL {
  try {
    const url = new URL(override?.trim() || DEFAULT_MARKETING_SITE_URL);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return new URL(DEFAULT_MARKETING_SITE_URL);
    }

    // bottega: The public apex redirects to www.
    if (url.hostname === "getbottega.app") url.hostname = "www.getbottega.app";
    url.search = "";
    url.hash = "";
    url.pathname = `${url.pathname.replace(/\/+$/, "")}/`;
    return url;
  } catch {
    return new URL(DEFAULT_MARKETING_SITE_URL);
  }
}

const MARKETING_SITE_URL = resolveMarketingSiteUrl(process.env.EXPO_PUBLIC_MARKETING_SITE_URL);

function marketingSiteDocumentUrl(path: string): string {
  return new URL(path, MARKETING_SITE_URL).toString();
}

// bottega: Link to the published documents directly, including their translated versions.
export const LEGAL_URL = marketingSiteDocumentUrl("privacy-policy/");

// bottega: Prefer a published translation and keep unsupported languages on the canonical policy.
export function privacyPolicyUrl(locale: string): string {
  const language = locale.split("-")[0];
  const prefix = language === "zh" ? "zh-CN" : language;
  return prefix && ["zh-CN", "ja", "fr", "es"].includes(prefix)
    ? marketingSiteDocumentUrl(prefix + "/privacy-policy/")
    : LEGAL_URL;
}
const ALLOWED_LEGAL_DOCUMENT_URLS = ["", "zh-CN/", "ja/", "fr/", "es/"].flatMap((prefix) => [
  marketingSiteDocumentUrl(prefix + "privacy-policy/"),
  marketingSiteDocumentUrl(prefix + "terms-of-service/"),
]);

function webDocumentIdentity(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;

    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    return `${url.origin}${pathname}`;
  } catch {
    return null;
  }
}

const ALLOWED_LEGAL_DOCUMENT_IDENTITIES = new Set(
  ALLOWED_LEGAL_DOCUMENT_URLS.map(webDocumentIdentity).filter(
    (value): value is string => value !== null,
  ),
);

export function isLegalDocumentUrl(value: string): boolean {
  const identity = webDocumentIdentity(value);
  return identity !== null && ALLOWED_LEGAL_DOCUMENT_IDENTITIES.has(identity);
}
