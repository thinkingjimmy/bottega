/**
 * [INPUT]: Slash command items, the provider name, and the composer's row renderer.
 * [OUTPUT]: A sheet that browses slash commands by category, and the rule for when to use it.
 * [POS]: Replaces the slash popover on portrait phones, where the keyboard leaves it too little room.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useEffect, type ReactNode } from "react";
import { Keyboard, useWindowDimensions } from "react-native";
import { Sheet } from "../../../components/ui/Sheet";
import type { ComposerCommandItem } from "../ComposerCommandPopover";
import { ComposerSlashMenu } from "./ComposerSlashMenu";

/** Below this width a window is a phone, not an unfolded foldable or a tablet. */
const PHONE_MAX_WIDTH = 600;

export function useSlashSheetPresentation(): boolean {
  const { width, height } = useWindowDimensions();
  return width < PHONE_MAX_WIDTH && height > width;
}

export function ComposerSlashSheet(props: {
  readonly items: readonly ComposerCommandItem[];
  readonly providerName: string | undefined;
  readonly renderItem: (item: ComposerCommandItem, isLast: boolean) => ReactNode;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the sheet covers the composer, so the native keyboard goes down while it is open
  useEffect(() => {
    Keyboard.dismiss();
  }, []);
  return (
    <Sheet title={gt("Commands")} onClose={props.onClose}>
      <ComposerSlashMenu
        items={props.items}
        providerName={props.providerName}
        presentation="sheet"
        renderItem={props.renderItem}
      />
    </Sheet>
  );
}
