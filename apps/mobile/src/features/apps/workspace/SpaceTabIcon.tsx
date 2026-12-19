/**
 * [INPUT]: Tabler-compatible IconProps (size, color, strokeWidth, accessibility props).
 * [OUTPUT]: Outline and filled monochrome Space icons (desktop-synced 3 rounded squares + 1 circle) for the Space dock tab.
 * [POS]: Registered in AppSymbol (iOS & Android) as "bottega.space" and "bottega.space.fill".
 * [PROTOCOL]: Update this header when making changes.
 */

import type { IconProps } from "@tabler/icons-react-native/types";
import { forwardRef } from "react";
import Svg, { Circle, Rect } from "react-native-svg";

function createSpaceTabIcon(filled: boolean) {
  return forwardRef<Svg, IconProps>(function SpaceTabIcon(
    { color = "currentColor", size = 24, strokeWidth, ...rest },
    ref,
  ) {
    if (filled) {
      return (
        <Svg ref={ref} width={size} height={size} viewBox="0 0 24 24" fill={color} {...rest}>
          <Rect x={2.8} y={2.8} width={8.4} height={8.4} rx={2.2} />
          <Rect x={12.8} y={2.8} width={8.4} height={8.4} rx={2.2} />
          <Rect x={2.8} y={12.8} width={8.4} height={8.4} rx={2.2} />
          <Circle cx={17} cy={17} r={4.3} />
        </Svg>
      );
    }

    const stroke = strokeWidth ?? 1.75;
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
        <Rect x={3.5} y={3.5} width={7} height={7} rx={1.7} />
        <Rect x={13.5} y={3.5} width={7} height={7} rx={1.7} />
        <Rect x={3.5} y={13.5} width={7} height={7} rx={1.7} />
        <Circle cx={17} cy={17} r={3.6} />
      </Svg>
    );
  });
}

export const SpaceTabIcon = createSpaceTabIcon(false);
export const SpaceTabIconFilled = createSpaceTabIcon(true);
