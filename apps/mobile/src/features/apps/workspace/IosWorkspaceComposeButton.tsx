/**
 * [INPUT]: The native tab row's dimensions, active dock action mode, and press handler.
 * [OUTPUT]: An accessible system button aligned with the tab group for New chat or Space Create.
 * [POS]: Occupies the trailing edge of the compact iOS home bar.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Button, Image } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  background,
  buttonStyle,
  contentShape,
  frame,
  glassEffect,
  shapes,
} from "@expo/ui/swift-ui/modifiers";
import { useGT } from "gt-react-native";
import { NativeThemeHost } from "../../../components/ui/NativeThemeHost";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";

export type IosWorkspaceDockActionKind = "compose" | "space-create";

export function IosWorkspaceComposeButton(props: {
  readonly size: number;
  readonly bottom: number;
  readonly kind?: IosWorkspaceDockActionKind;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { size, kind = "compose" } = props;
  const isSpaceCreate = kind === "space-create";
  return (
    <NativeThemeHost
      style={{ width: size, height: size, marginBottom: props.bottom, marginEnd: 16 }}
    >
      <Button
        onPress={props.onPress}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(isSpaceCreate ? gt`Create` : gt`New chat`),
        ]}
      >
        <Image
          systemName={isSpaceCreate ? "plus" : "square.and.pencil"}
          size={24}
          modifiers={[
            frame({ width: size, height: size }),
            NATIVE_LIQUID_GLASS_SUPPORTED
              ? glassEffect({ glass: { variant: "regular", interactive: true }, shape: "circle" })
              : background({ type: "hierarchical", style: "quaternary" }, shapes.circle()),
            contentShape(shapes.circle()),
          ]}
        />
      </Button>
    </NativeThemeHost>
  );
}
