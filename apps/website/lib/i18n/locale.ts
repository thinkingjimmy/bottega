/**
 * [INPUT]: Uses only URL path semantics
 * [OUTPUT]: Exports Locale contracts, validation, language-menu data, and locale-aware path helpers
 * [POS]: Framework-independent URL language authority shared by static routes, navigation, metadata, and tests
 * [PROTOCOL]: Update this header when making changes.
 */

export const LOCALES = ["en", "zh-CN", "ja", "fr", "es"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const PREFIXED_LOCALES = LOCALES.filter((locale) => locale !== DEFAULT_LOCALE);

// The header uses short language marks to keep both preferences visible on narrow screens.
const LOCALE_MARKS: Record<Locale, string> = {
  en: "EN",
  "zh-CN": "拼",
  ja: "あ",
  fr: "FR",
  es: "ES",
};

export const LANGUAGE_OPTIONS: ReadonlyArray<{
  value: Locale;
  label: string;
}> = [
  { value: "zh-CN", label: "简体中文" },
  { value: "en", label: "English" },
  { value: "ja", label: "日本語" },
  { value: "fr", label: "Français" },
  { value: "es", label: "Español" },
];

export function languageMark(value: Locale): string {
  return LOCALE_MARKS[value];
}

export function isLocale(value: unknown): value is Locale {
  return LOCALES.includes(value as Locale);
}

export function stripLocale(pathname: string): string {
  const suffixAt = pathname.search(/[?#]/u);
  const path = suffixAt < 0 ? pathname : pathname.slice(0, suffixAt);
  const suffix = suffixAt < 0 ? "" : pathname.slice(suffixAt);
  const segments = path.split("/").filter(Boolean);
  let first = segments[0] ?? "";
  try {
    first = decodeURIComponent(first);
  } catch {
    // 非法转义不是 locale；保留原路径并交给路由层处理。
  }
  if (segments.length > 0 && isLocale(first)) {
    segments.shift();
  }
  const logical = `/${segments.join("/")}${path.endsWith("/") || segments.length === 0 ? "/" : ""}`;
  return `${logical.replace(/\/+/gu, "/")}${suffix}`;
}

export function localizedPath(locale: Locale, pathname: string): string {
  const logical = stripLocale(pathname);
  if (locale === DEFAULT_LOCALE) return logical;
  return `/${locale}${logical}`.replace(/\/+/gu, "/");
}
