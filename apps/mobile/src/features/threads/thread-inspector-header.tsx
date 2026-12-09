/**
 * [INPUT]: The thread title, transient status, and inspector presentation controls.
 * [OUTPUT]: The thread title, connection status, and inspector or full-screen controls.
 * [POS]: Draws the toolbar for a thread shown outside its usual workspace route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { Platform, View } from "react-native";

import { AppBar } from "../../components/ui/AppBar";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { ThreadHeaderStatus } from "./notices/ThreadHeaderStatus";

/** A thread shown outside its route: in the inspector pane, or presented full screen with a close. */
export type ThreadInspectorPresentation =
  | { readonly onMaximize: () => void }
  | { readonly onClose: () => void };

export function ThreadInspectorHeader(
  props: ThreadInspectorPresentation & {
    readonly title: string;
    readonly statusLabel?: string | null;
  },
) {
  const gt = useGT();
  // bottega: Android floats the status below the toolbar.
  const android = Platform.OS === "android";
  const subtitle = android ? undefined : (props.statusLabel ?? undefined);
  return (
    <View collapsable={false} className="z-10">
      {"onMaximize" in props ? (
        <AppBar
          title={props.title}
          subtitle={subtitle}
          // bottega: Place inspector maximize in the first left slot opposite the far-right close button.
          leadingAction={{
            accessibilityLabel: gt`Maximize thread`,
            icon: "arrow.up.left.and.arrow.down.right",
            onPress: props.onMaximize,
          }}
        />
      ) : (
        <SheetHeader
          title={props.title}
          subtitle={subtitle}
          onClose={props.onClose}
          accessibilityLabel={gt`Close thread`}
        />
      )}
      {android && props.statusLabel ? <ThreadHeaderStatus label={props.statusLabel} /> : null}
    </View>
  );
}
