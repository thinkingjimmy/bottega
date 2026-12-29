/**
 * [INPUT]: A named App icon or inline PNG from the host catalog and its display size.
 * [OUTPUT]: A local, fixed-size icon for an App with a native symbol on decode failure.
 * [POS]: Shared by the Apps directory, project shortcuts and pinned cards.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useState } from "react";
import { Image, View } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";

const xLogo = require("../../../assets/apps/x.png");

function glyph(icon: string) {
  switch (icon) {
    case "globe":
      return "globe";
    case "notebook-pen":
      return "square.and.pencil";
    case "wallet":
      return "wallet.pass";
    case "file":
    case "file-text":
      return "doc.text";
    default:
      return "macwindow";
  }
}

export function AppIcon({
  icon,
  size = "card",
}: {
  icon: string;
  size?: "small" | "card" | "pinned";
}) {
  const [failed, setFailed] = useState<string>();
  const source =
    icon === "brand-x"
      ? xLogo
      : icon.startsWith("data:image/png;base64,")
        ? { uri: icon }
        : undefined;
  const pinned = size === "pinned";
  return (
    <View
      className={
        pinned
          ? "size-[39px] shrink-0 items-center justify-center overflow-hidden rounded-[12px]"
          : size === "small"
            ? "size-[18px] shrink-0 items-center justify-center overflow-hidden rounded-[4px]"
            : "size-[34px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-subtle"
      }
    >
      {source && failed !== icon ? (
        <Image
          source={source}
          className="size-full"
          accessible={false}
          fadeDuration={0}
          onError={() => setFailed(icon)}
        />
      ) : (
        <SymbolView
          name={glyph(icon)}
          size={pinned ? 21 : size === "small" ? 18 : 17}
          tintColorClassName={pinned ? "accent-white" : "accent-icon"}
          type="monochrome"
        />
      )}
    </View>
  );
}
