/**
 * [INPUT]: Trigger menu items, mode/query metadata, provider name, and the composer's row renderer.
 * [OUTPUT]: A sheet that browses `@` or `/` items with recents and drill-down categories on portrait phones.
 * [POS]: Replaces the inline popover on portrait phones, where the keyboard leaves too little room.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ComposerTriggerMenuMode } from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { useGT } from "gt-react-native";
import { useEffect, type ReactNode } from "react";
import { Keyboard, useWindowDimensions } from "react-native";
import { Sheet } from "../../../components/ui/Sheet";
import type { ComposerCommandItem } from "../composerCommandItem";
import { ComposerSlashMenu } from "./ComposerSlashMenu";

/** Below this width a window is a phone, not an unfolded foldable or a tablet. */
const PHONE_MAX_WIDTH = 600;

export function useSlashSheetPresentation(): boolean {
  const { width, height } = useWindowDimensions();
  return width < PHONE_MAX_WIDTH && height > width;
}

export function ComposerSlashSheet(props: {
  readonly items: readonly ComposerCommandItem[];
  readonly mode: ComposerTriggerMenuMode;
  readonly query: string;
  readonly atMessageStart: boolean;
  readonly scopeKey: string;
  readonly providerName: string | undefined;
  readonly renderItem: (
    item: ComposerCommandItem,
    isLast: boolean,
    options?: { readonly trailingMeta?: string },
  ) => ReactNode;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the sheet covers the composer, so the native keyboard goes down while it is open
  useEffect(() => {
    Keyboard.dismiss();
  }, []);
  return (
    <Sheet
      title={props.mode === "mention" ? gt`References & skills` : gt`Commands`}
      onClose={props.onClose}
    >
      <ComposerSlashMenu
        items={props.items}
        mode={props.mode}
        query={props.query}
        atMessageStart={props.atMessageStart}
        lockedFromDollar={false}
        scopeKey={props.scopeKey}
        providerName={props.providerName}
        presentation="sheet"
        renderItem={props.renderItem}
      />
    </Sheet>
  );
}
