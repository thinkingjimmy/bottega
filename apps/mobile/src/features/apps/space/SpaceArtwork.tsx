/**
 * [INPUT]: Creation kind identifiers, color scheme, and optional icon/tile dimensions.
 * [OUTPUT]: Crisp react-native-svg Space brand badge, pastel chalk-doodle creation tiles, and fine-line icons.
 * [POS]: Shared visual primitives for SpaceScreen, SpaceAppDetailScreen, and MobileAppsDirectoryScreen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { View } from "react-native";
import Svg, { Circle, Ellipse, G, Path, Rect } from "react-native-svg";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { spaceTilePalette } from "./spaceScreen.logic";
import type { SpaceCreationKind } from "./spaceTypes";

export function SpaceBrandGlyph(props: { readonly size?: number; readonly color?: string }) {
  const size = props.size ?? 24;
  const color = props.color ?? "#ffffff";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x={3}
        y={3}
        width={7}
        height={7}
        rx={1.6}
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Rect
        x={14}
        y={3}
        width={7}
        height={7}
        rx={1.6}
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Rect
        x={3}
        y={14}
        width={7}
        height={7}
        rx={1.6}
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle
        cx={17.5}
        cy={17.5}
        r={3.6}
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SpaceBrandIcon(props: { readonly size?: "md" | "lg" }) {
  const large = props.size === "lg";
  const boxSize = large ? 68 : 46;
  const radius = large ? 18 : 13;
  const glyphSize = large ? 34 : 23;
  const ringSize = large ? 66 : 44;

  return (
    <View
      style={{
        width: boxSize,
        height: boxSize,
        borderRadius: radius,
        backgroundColor: "#2d55b2",
        borderWidth: 1,
        borderColor: "#254ba3",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          right: large ? -18 : -12,
          bottom: large ? -28 : -18,
          width: ringSize,
          height: ringSize,
          borderRadius: ringSize / 2,
          borderWidth: 1,
          borderColor: "rgba(255,255,255,0.22)",
          backgroundColor: "rgba(255,255,255,0.08)",
        }}
      />
      <SpaceBrandGlyph size={glyphSize} color="#ffffff" />
    </View>
  );
}

export function SpaceCreationIcon(props: {
  readonly kind: SpaceCreationKind;
  readonly size?: number;
  readonly color: string;
}) {
  const size = props.size ?? 26;
  const { color, kind } = props;

  switch (kind) {
    case "base":
      return (
        <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <Ellipse cx={10} cy={4.75} rx={6.5} ry={2.5} stroke={color} strokeWidth={1.65} />
          <Path
            d="M3.5 4.75v10.5c0 1.38 2.91 2.5 6.5 2.5s6.5-1.12 6.5-2.5V4.75"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M3.5 10c0 1.38 2.91 2.5 6.5 2.5s6.5-1.12 6.5-2.5"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case "docs":
      return (
        <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <Path
            d="M6 2.25h5.6c.4 0 .78.16 1.06.44l3.65 3.65c.28.28.44.66.44 1.06v7.85A2.75 2.75 0 0 1 14 18H6a2.75 2.75 0 0 1-2.75-2.75V5A2.75 2.75 0 0 1 6 2.25Z"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M12 2.4v2.85a2 2 0 0 0 2 2h2.6"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case "slides":
      return (
        <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <Path
            d="M1.25 2.75h17.5M2.75 2.75v8.75A2.25 2.25 0 0 0 5 13.75h10a2.25 2.25 0 0 0 2.25-2.25V2.75M10 13.75l-3 4M10 13.75l3 4"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case "sheets":
      return (
        <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <Rect
            x={2.25}
            y={2.25}
            width={15.5}
            height={15.5}
            rx={3}
            stroke={color}
            strokeWidth={1.65}
          />
          <Path
            d="M2.25 7.5h15.5M2.25 12.5h15.5M7 2.25v15.5"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
          />
        </Svg>
      );
    case "design":
      return (
        <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <Path
            d="M10 2.25c-4.75 0-8.5 3.3-8.5 7.6 0 4.5 3.55 8.15 8.2 8.15 3.1 0 5.55-1.25 5.55-3.4 0-1.25-1.15-1.75-1.15-2.8 0-1.2 1.05-1.6 2.25-2.2 1.3-.65 2.15-1.5 2.15-3C18.5 3.95 14.6 2.25 10 2.25Z"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx={8} cy={6.6} r={1.35} fill={color} />
          <Circle cx={12.4} cy={6.9} r={1.35} fill={color} />
          <Circle cx={5.2} cy={10.3} r={1.35} fill={color} />
        </Svg>
      );
    case "data":
      return (
        <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <Path
            d="M1.75 16.25V11.5c0-.97.78-1.75 1.75-1.75H7V4c0-.97.78-1.75 1.75-1.75h2c.97 0 1.75.78 1.75 1.75v2.25h3.75c.97 0 1.75.78 1.75 1.75v8.25c0 .97-.78 1.75-1.75 1.75H3.5c-.97 0-1.75-.78-1.75-1.75Z"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M7 9.75V18M12.5 6.25V18"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
          />
        </Svg>
      );
    case "whiteboard":
      return (
        <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <Path
            d="M11.52 8.25A5 5 0 1 0 8.25 11.52"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Rect
            x={8.25}
            y={8.25}
            width={10}
            height={10}
            rx={2.25}
            stroke={color}
            strokeWidth={1.65}
          />
        </Svg>
      );
    case "motion":
      return (
        <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <Path
            d="M3.75 6.6h2M1.5 10H5M3.75 13.4h2"
            stroke={color}
            strokeWidth={1.65}
            strokeLinecap="round"
          />
          <Circle cx={13.75} cy={10} r={4.75} stroke={color} strokeWidth={1.65} />
        </Svg>
      );
    case "design-system":
      return (
        <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <Rect
            x={2.25}
            y={2.25}
            width={6.75}
            height={6.75}
            rx={1.75}
            stroke={color}
            strokeWidth={1.65}
          />
          <Circle cx={14.4} cy={5.6} r={3.4} stroke={color} strokeWidth={1.65} />
          <Circle cx={5.6} cy={14.4} r={3.4} stroke={color} strokeWidth={1.65} />
          <Rect
            x={11}
            y={11}
            width={6.75}
            height={6.75}
            rx={1.75}
            stroke={color}
            strokeWidth={1.65}
          />
        </Svg>
      );
  }
}

function SpaceTileDoodle(props: { readonly kind: SpaceCreationKind; readonly color: string }) {
  const { color, kind } = props;
  const opacity = kind === "base" ? 0.15 : 0.14;
  return (
    <Svg
      viewBox="0 0 140 100"
      preserveAspectRatio="xMidYMid slice"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: "100%",
        height: "100%",
      }}
    >
      {kind === "base" ? (
        <G fill="none" stroke={color} strokeWidth={7} strokeOpacity={opacity}>
          <Rect x={-8} y={16} width={52} height={32} rx={8} />
          <Rect x={-8} y={60} width={52} height={32} rx={8} />
          <Rect x={56} y={16} width={52} height={46} rx={8} />
          <Rect x={56} y={74} width={52} height={28} rx={8} />
          <Rect x={120} y={28} width={36} height={40} rx={8} />
        </G>
      ) : null}
      {kind === "docs" ? (
        <Path
          d="M12 28c5 14 10 27 15 38 7-10 14-21 20-31 4 9 8 19 11 28M84 74c9-10 18-20 27-30 4 11 7 23 11 34 6-8 12-15 20-23"
          fill="none"
          stroke={color}
          strokeWidth={7}
          strokeOpacity={opacity}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
      {kind === "slides" ? (
        <G
          fill="none"
          stroke={color}
          strokeWidth={7}
          strokeOpacity={opacity}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Rect x={-14} y={45} width={107} height={72} rx={11} />
          <Rect x={4} y={66} width={116} height={52} rx={11} />
          <Path d="M17 86h55" />
        </G>
      ) : null}
      {kind === "sheets" ? (
        <Path
          d="M9 -6v94M51 -6v94M90 -6v94M-6 23h122M-6 57h122"
          fill="none"
          stroke={color}
          strokeWidth={7}
          strokeOpacity={opacity}
          strokeLinecap="round"
        />
      ) : null}
      {kind === "design" ? (
        <G fill="none" stroke={color} strokeWidth={7} strokeOpacity={opacity}>
          <Rect x={15} y={18} width={106} height={64} />
          <Rect x={8} y={11} width={14} height={14} rx={2} />
          <Rect x={114} y={11} width={14} height={14} rx={2} />
          <Rect x={8} y={75} width={14} height={14} rx={2} />
          <Rect x={114} y={75} width={14} height={14} rx={2} />
        </G>
      ) : null}
      {kind === "data" ? (
        <Path
          d="M38 94v20M70 81v33M101 67v47M132 48v66"
          fill="none"
          stroke={color}
          strokeWidth={11}
          strokeOpacity={opacity}
          strokeLinecap="round"
        />
      ) : null}
      {kind === "whiteboard" ? (
        <G
          fill="none"
          stroke={color}
          strokeWidth={7}
          strokeOpacity={opacity}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Rect x={-12} y={60} width={46} height={31} rx={7} />
          <Path d="M36 81c22-3 42-12 62-36 8-10 16-19 25-25M104 25l20-6 2 26" />
        </G>
      ) : null}
      {kind === "motion" ? (
        <Path
          d="M19 44c13-4 26-5 38-4 14 1 23 13 34 15 16 3 33-5 49-4M19 68c13 1 26 3 38 5 16 3 26 13 42 14 15 1 28-6 41-7"
          fill="none"
          stroke={color}
          strokeWidth={7}
          strokeOpacity={opacity}
          strokeLinecap="round"
        />
      ) : null}
      {kind === "design-system" ? (
        <G fill="none" stroke={color} strokeWidth={7} strokeOpacity={opacity}>
          <Circle cx={20} cy={22} r={13} />
          <Rect x={98} y={6} width={32} height={26} rx={6} />
          <Rect x={8} y={66} width={34} height={28} rx={6} />
          <Circle cx={118} cy={76} r={15} />
        </G>
      ) : null}
    </Svg>
  );
}

export function SpaceCreationTileArtwork(props: {
  readonly kind: SpaceCreationKind;
  readonly isDark: boolean;
  readonly iconSize?: number;
  readonly radius?: number;
}) {
  const palette = spaceTilePalette(props.kind, props.isDark);
  const radius = props.radius ?? 13;
  return (
    <View
      style={{
        width: "100%",
        aspectRatio: 10 / 7,
        borderRadius: radius,
        backgroundColor: palette.wash,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <SpaceTileDoodle kind={props.kind} color={palette.ink} />
      <SpaceCreationIcon kind={props.kind} size={props.iconSize ?? 28} color={palette.ink} />
    </View>
  );
}

export function SpacePersonalDraftsIcon(props: { readonly size?: number }) {
  const size = props.size ?? 30;
  const radius = Math.round(size * 0.26);
  const iconSize = Math.max(11, Math.round(size * 0.48));
  return (
    <View
      className="items-center justify-center border border-dashed border-border bg-subtle"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
      }}
    >
      <SymbolView
        name="pencil"
        size={iconSize}
        tintColorClassName="accent-foreground-muted"
        type="monochrome"
      />
    </View>
  );
}

export function SpaceMoreTileArtwork(props: {
  readonly isDark: boolean;
  readonly radius?: number;
}) {
  const color = props.isDark ? "#a1a1aa" : "#636369";
  return (
    <View
      style={{
        width: "100%",
        aspectRatio: 10 / 7,
        borderRadius: props.radius ?? 13,
        backgroundColor: props.isDark ? "#232327" : "#f1f1f2",
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: props.isDark ? "#27272a" : "#e5e5e7",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
        <Rect x={4} y={4} width={6} height={6} rx={1.5} stroke={color} strokeWidth={1.9} />
        <Rect x={14} y={4} width={6} height={6} rx={1.5} stroke={color} strokeWidth={1.9} />
        <Rect x={4} y={14} width={6} height={6} rx={1.5} stroke={color} strokeWidth={1.9} />
        <Path d="M17 14v6M14 17h6" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
      </Svg>
    </View>
  );
}
