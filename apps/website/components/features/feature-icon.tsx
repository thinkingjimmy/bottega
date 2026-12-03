/**
 * [INPUT]: Uses FeatureRecord icon names and the shared Stroke/glyph primitives
 * [OUTPUT]: Exports the FeatureIcon component
 * [POS]: Renders the bare Stroke icon for a feature entry in the header menu
 * [PROTOCOL]: Update this header when making changes.
 */

import { Stroke, glyph } from "../icons";
import type { FeatureRecord } from "./catalog";

export function FeatureIcon({
  feature,
  size = 18,
}: {
  feature: Pick<FeatureRecord, "icon">;
  size?: number;
}) {
  return <Stroke d={glyph(feature.icon)} size={size} width={1.8} />;
}
