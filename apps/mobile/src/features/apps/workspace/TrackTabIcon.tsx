/**
 * [INPUT]: Tabler-compatible IconProps (size, color, strokeWidth, accessibility props).
 * [OUTPUT]: Outline and filled monochrome Track icons (PR arc + Issue ring-dot) for the merged PR & Issues dock tab.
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
    const stroke = filled ? 2.1 : (strokeWidth ?? 1.85);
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
        <Circle cx={17} cy={7.5} r={3.5} />
        <Circle cx={17} cy={7.5} r={filled ? 1.35 : 1.15} fill={color} stroke="none" />
        <Circle cx={6.5} cy={6.5} r={2.15} fill={filled ? color : "none"} />
        <Circle cx={6.5} cy={17.5} r={2.15} fill={filled ? color : "none"} />
        <Path d="M6.5 8.65V15.35" />
        <Path d="M8.65 17.5H13.8A3.2 3.2 0 0 0 17 14.3V12.5" />
      </Svg>
    );
  });
}

export const TrackTabIcon = createTrackTabIcon(false);
export const TrackTabIconFilled = createTrackTabIcon(true);
