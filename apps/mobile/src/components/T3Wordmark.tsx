import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
// bottega: Match the native mark to its shared vector bounds.
import {
  BOTTEGA_MARK_ASPECT_RATIO,
  BOTTEGA_MARK_PATH,
  BOTTEGA_MARK_VIEWBOX,
} from "@t3tools/shared/bottega/mark";
import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  // bottega: Keep the narrow brush silhouette centered during launch.
  const aspectRatio = BOTTEGA_MARK_ASPECT_RATIO;
  return (
    <Svg
      accessibilityLabel={BOTTEGA_NAME}
      height={props.height}
      width={props.height * aspectRatio}
      viewBox={BOTTEGA_MARK_VIEWBOX}
    >
      <ThemedPath
        d={BOTTEGA_MARK_PATH}
        fillRule="evenodd"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
