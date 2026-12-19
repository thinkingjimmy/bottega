/**
 * [INPUT]: Tabler-compatible IconProps (size, color, strokeWidth, accessibility props).
 * [OUTPUT]: Outline and filled monochrome Pull Request icons optically calibrated to Chats and Settings for the Track / PR dock tab.
 * [POS]: Registered in AppSymbol (iOS & Android) as "git.track" and "git.track.fill".
 * [PROTOCOL]: Update this header when making changes.
 */

import type { IconProps } from "@tabler/icons-react-native/types";
import { forwardRef } from "react";
import Svg, { Circle, Path } from "react-native-svg";

function createTrackTabIcon(filled: boolean) {
  return forwardRef<Svg, IconProps>(function TrackTabIcon(
    { color = "currentColor", size = 24, strokeWidth, ...rest },
    ref,
  ) {
    const stroke = filled ? 2 : (strokeWidth ?? 1.75);
    const nodeRadius = filled ? 2.75 : 2.2;
    const nodeFill = filled ? color : "none";
    const nodeStroke = filled ? "none" : color;

    return (
      <Svg
        ref={ref}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...rest}
      >
        <Circle cx={6.2} cy={5.8} r={nodeRadius} fill={nodeFill} stroke={nodeStroke} />
        <Circle cx={6.2} cy={18.2} r={nodeRadius} fill={nodeFill} stroke={nodeStroke} />
        <Path d="M6.2 8.0V16.0" />
        <Circle cx={17.8} cy={18.2} r={nodeRadius} fill={nodeFill} stroke={nodeStroke} />
        <Path d="M17.8 16.0V9.0A3.2 3.2 0 0 0 14.6 5.8H11.8" />
        <Path d="M14.0 3.6L11.5 5.8L14.0 8.0" />
      </Svg>
    );
  });
}

export const TrackTabIcon = createTrackTabIcon(false);
export const TrackTabIconFilled = createTrackTabIcon(true);
