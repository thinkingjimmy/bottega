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
  | { readonly onMaximize: () => void; readonly onBack?: () => void }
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
  const maximizeAction =
    "onMaximize" in props
      ? {
          accessibilityLabel: gt`Maximize thread`,
          icon: "arrow.up.left.and.arrow.down.right" as const,
          onPress: props.onMaximize,
        }
      : null;
  return (
    <View collapsable={false} className="z-10">
      {"onMaximize" in props && maximizeAction ? (
        <AppBar
          title={props.title}
          subtitle={subtitle}
          onBack={props.onBack}
          // bottega: Keep Back leftmost when returning to Agents, placing Maximize beside Close on the right.
          leadingAction={props.onBack ? undefined : maximizeAction}
          actions={props.onBack ? [maximizeAction] : undefined}
        />
      ) : (
        <SheetHeader
          title={props.title}
          subtitle={subtitle}
          onClose={"onClose" in props ? props.onClose : () => {}}
          accessibilityLabel={gt`Close thread`}
        />
      )}
      {android && props.statusLabel ? <ThreadHeaderStatus label={props.statusLabel} /> : null}
    </View>
  );
}
