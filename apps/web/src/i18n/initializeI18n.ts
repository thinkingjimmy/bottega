import { initializeGT } from "gt-react";

// bottega: Read locales from gt.config.json rather than ./locales so importing this in
// test setup never pulls bottegaFeatures into the module graph before browser tests mock it.
import gtConfig from "../../gt.config.json";
import { loadOptionalChunk } from "../lib/chunkReloadGuard";

const DEFAULT_LOCALE = gtConfig.defaultLocale;
const ALL_LOCALES = [DEFAULT_LOCALE, ...gtConfig.locales];

// English is the source text, so it never loads a chunk.
async function loadTranslations(locale: string): Promise<unknown> {
  if (locale === DEFAULT_LOCALE) return {};
  const module: { default: unknown } = await loadOptionalChunk(
    () => import(`./translations/${locale}.json`),
  );
  return module.default;
}

initializeGT({
  defaultLocale: DEFAULT_LOCALE,
  locales: ALL_LOCALES,
  loadTranslations,
});
