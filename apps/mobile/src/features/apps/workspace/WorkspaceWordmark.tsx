/**
 * [INPUT]: The shared horizontal wordmark, sidebar theme, optional surface tint and available header width.
 * [OUTPUT]: A tinted Bottega wordmark that fits inside its parent heading.
 * [POS]: Shared by the thread list and compact workspace headers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Image } from "react-native";
import { useControlTheme } from "../../../components/ui/useControlTheme";

const wordmark = require("../../../../../web/src/bottega/sidebar/wordmark.png");

export function WorkspaceWordmark({
  maxWidth,
  tintColor,
  scale = 1,
}: {
  readonly maxWidth?: number | undefined;
  readonly tintColor?: string;
  readonly scale?: number;
}) {
  const { colors } = useControlTheme();
  const width = 83 * scale;
  const renderedWidth = Math.min(width, maxWidth ?? width);
  return (
    <Image
      accessible={false}
      source={wordmark}
      resizeMode="contain"
      style={{
        width: renderedWidth,
        height: 31 * scale,
        tintColor: tintColor ?? colors["--color-drawer-foreground"],
        // Lift the brush handle so the lettering centers optically beside header controls and badges.
        transform: [{ translateY: -(renderedWidth * 2) / 83 }],
      }}
    />
  );
}
