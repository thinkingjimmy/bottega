/**
 * [INPUT]: Installed template base editor type, optional local icon data URL (`svg` or bitmap), size, and theme appearance.
 * [OUTPUT]: Resilient template icon badge that renders local SVG/bitmap data URLs with automatic fallback to SpaceCreationIcon.
 * [POS]: Shared visual icon for SpaceCreateSheet installed template rows and SpaceUseTemplateSheet header.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import * as Base64 from "effect/encoding/Base64";
import * as Result from "effect/Result";
import { Component, useState, type ReactNode } from "react";
import { Image, View } from "react-native";
import { SvgXml } from "react-native-svg";

import {
  decodeDataUriComponent,
  INLINE_SVG_DATA_URL,
  SVG_BASE64_MARKER,
} from "../../../lib/svgDataUrl";
import { SpaceCreationIcon } from "./SpaceArtwork";
import { spaceTilePalette } from "./spaceScreen.logic";

function decodeSvgDataUrl(dataUrl: string): string | null {
  const header = INLINE_SVG_DATA_URL.exec(dataUrl)?.[0];
  if (!header) return null;
  const body = dataUrl.slice(header.length);
  if (SVG_BASE64_MARKER.test(header.slice(0, -1))) {
    const decoded = Base64.decodeString(body.replace(/\s+/g, ""));
    return Result.isSuccess(decoded) && decoded.success.trim().length > 0 ? decoded.success : null;
  }
  const xml = decodeDataUriComponent(body).trim();
  return xml.length > 0 ? xml : null;
}

class SvgFallbackBoundary extends Component<
  { readonly fallback: ReactNode; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function SpaceTemplateIcon(props: {
  readonly base: OpenArtifactTypeId;
  readonly cachedIconDataUrl: string | null;
  readonly isDark: boolean;
  readonly size?: number;
}) {
  const size = props.size ?? 34;
  const radius = Math.round(size * 0.28);
  const palette = spaceTilePalette(props.base, props.isDark);
  const [imageFailed, setImageFailed] = useState(false);

  const fallback = (
    <SpaceCreationIcon kind={props.base} size={Math.round(size * 0.56)} color={palette.ink} />
  );

  const dataUrl = props.cachedIconDataUrl?.trim() || null;
  const svgXml = dataUrl ? decodeSvgDataUrl(dataUrl) : null;
  const isBitmapDataUrl =
    !svgXml &&
    !imageFailed &&
    dataUrl !== null &&
    /^data:image\/(?:png|jpe?g|webp);base64,/i.test(dataUrl);

  const innerSize = Math.round(size * 0.72);

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: palette.wash,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {svgXml ? (
        <SvgFallbackBoundary fallback={fallback}>
          <SvgXml xml={svgXml} width={innerSize} height={innerSize} />
        </SvgFallbackBoundary>
      ) : isBitmapDataUrl ? (
        <Image
          source={{ uri: dataUrl }}
          resizeMode="contain"
          onError={() => setImageFailed(true)}
          style={{ width: innerSize, height: innerSize, borderRadius: Math.max(4, radius - 3) }}
        />
      ) : (
        fallback
      )}
    </View>
  );
}
