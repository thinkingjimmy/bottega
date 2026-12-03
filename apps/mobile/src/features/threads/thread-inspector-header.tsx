/**
 * [INPUT]: The thread title, transient status, and inspector presentation controls.
 * [OUTPUT]: A stable header and floating status for the inspector or full-screen thread.
 * [POS]: Draws the toolbar for a thread shown outside its usual workspace route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { View } from "react-native";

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
  // bottega: The overlay sits above the body without changing the toolbar's height.
  return (
    <View collapsable={false} className="z-10">
      {"onMaximize" in props ? (
        <AppBar
          title={props.title}
          actions={[
            {
              accessibilityLabel: gt("Maximize thread"),
              icon: "arrow.up.left.and.arrow.down.right",
              onPress: props.onMaximize,
            },
          ]}
        />
      ) : (
        <SheetHeader
          title={props.title}
          onClose={props.onClose}
          accessibilityLabel={gt("Close thread")}
        />
      )}
      {props.statusLabel ? <ThreadHeaderStatus label={props.statusLabel} /> : null}
    </View>
  );
}
