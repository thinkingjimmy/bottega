import { isHidden } from "@t3tools/shared/bottegaFeatures";

import gtConfig from "../../gt.config.json";

export const DEFAULT_LOCALE = gtConfig.defaultLocale;
// A hidden locale keeps its catalogs but leaves the pickers and the detection.
export const SUPPORTED_LOCALES: ReadonlyArray<string> = [
  DEFAULT_LOCALE,
  ...gtConfig.locales,
].filter((locale) => !isHidden(`locale-${locale}`));
