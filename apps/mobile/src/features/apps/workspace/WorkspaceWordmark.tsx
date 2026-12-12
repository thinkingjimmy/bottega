/**
 * [INPUT]: The shared horizontal wordmark, the sidebar theme and available header width.
 * [OUTPUT]: A tinted Bottega wordmark that fits inside its parent heading.
 * [POS]: Shared by the thread list and compact workspace headers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Image } from "react-native";
import { useControlTheme } from "../../../components/ui/useControlTheme";

const wordmark = require("../../../../../web/src/bottega/sidebar/wordmark.png");

export function WorkspaceWordmark({
  maxWidth,
  scale = 1,
}: {
  readonly maxWidth?: number | undefined;
  readonly scale?: number;
}) {
  const { colors } = useControlTheme();
  const width = 83 * scale;
  return (
    <Image
      accessible={false}
      source={wordmark}
      resizeMode="contain"
      style={{
        width: Math.min(width, maxWidth ?? width),
        height: 31 * scale,
        tintColor: colors["--color-drawer-foreground"],
      }}
    />
  );
}
