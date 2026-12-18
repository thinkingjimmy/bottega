/**
 * [INPUT]: `@t3tools/client-runtime/locales` and `apps/mobile/src/i18n/locales`.
 * [OUTPUT]: `resolveMobileLocaleSelection` — selects the active mobile catalog and formatting locales from the stored preference.
 * [POS]: Bottega mobile settings locale helper called by `apps/mobile/src/i18n/I18nProvider.tsx`.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolveLocaleSelection, SYSTEM_LANGUAGE } from "@t3tools/client-runtime/locales";

import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "../../../i18n/locales";

/** Resolves the active mobile locale, following the device language until the user picks one. */
export function resolveMobileLocaleSelection(
  savedLanguage: string | undefined,
  nativeLocales: ReadonlyArray<string>,
) {
  return resolveLocaleSelection(
    savedLanguage ?? SYSTEM_LANGUAGE,
    nativeLocales,
    SUPPORTED_LOCALES,
    DEFAULT_LOCALE,
  );
}
