import { initializeGT } from "gt-react";

import gtConfig from "../../gt.config.json";

const DEFAULT_LOCALE = gtConfig.defaultLocale;

// English is the source text, so it never loads a chunk.
async function loadTranslations(locale: string): Promise<unknown> {
  if (locale === DEFAULT_LOCALE) return {};
  const module: { default: unknown } = await import(`./translations/${locale}.json`);
  return module.default;
}

/**
 * Sets up GT's singletons. `<I18nProvider>` names the locale and GT loads its catalog.
 * `locales` stays a parameter — importing the filtered list from ./locales would pull
 * bottegaFeatures into the test setup module graph, where browser tests can no longer mock it.
 * The app passes its visible locales; tests omit the parameter and get every catalog.
 */
export function initializeI18n(
  locales: ReadonlyArray<string> = [gtConfig.defaultLocale, ...gtConfig.locales],
): void {
  initializeGT({
    defaultLocale: DEFAULT_LOCALE,
    locales: [...locales],
    loadTranslations,
  });
}
