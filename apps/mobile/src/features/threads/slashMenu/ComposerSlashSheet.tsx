/**
 * [INPUT]: Trigger menu items, mode/query metadata, provider name, empty message, editor blur handler, selection handler, and close callback.
 * [OUTPUT]: An expanded Inset Grouped native sheet that browses `@`, `/`, or `$` items across iOS and Android.
 * [POS]: Opened automatically on cramped triggers or on demand via the Expand button, blurring the custom native composer editor while open.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  composerTriggerCategoryLabel,
  type ComposerTriggerMenuMode,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent } from "react";
import { KeyboardController } from "react-native-keyboard-controller";

import { Sheet } from "../../../components/ui/Sheet";
import type { ComposerCommandItem } from "../composerCommandItem";
import { ComposerSlashMenu } from "./ComposerSlashMenu";

export function ComposerSlashSheet(props: {
  readonly items: readonly ComposerCommandItem[];
  readonly mode: ComposerTriggerMenuMode;
  readonly query: string;
  readonly atMessageStart: boolean;
  readonly lockedFromDollar?: boolean;
  readonly scopeKey: string;
  readonly providerName: string | undefined;
  readonly emptyMessage?: string | undefined;
  readonly onDismissEditor?: (() => void) | undefined;
  readonly onSelect: (item: ComposerCommandItem) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  // bottega: Custom native composer editors ignore Keyboard.dismiss(); use KeyboardController and blur the editor handle directly.
  const dismissEditor = useEffectEvent(() => {
    void KeyboardController.dismiss({ animated: true });
    props.onDismissEditor?.();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the sheet covers the composer, so the native editor blurs and keyboard dismisses while it is open
  useEffect(() => {
    dismissEditor();
  }, []);

  const title = props.lockedFromDollar
    ? composerTriggerCategoryLabel("skills", props.providerName, m)
    : props.mode === "mention"
      ? gt`References & skills`
      : gt`Commands`;

  return (
    <Sheet title={title} headerStyle="centered-close" surfaceTone="grouped" onClose={props.onClose}>
      <ComposerSlashMenu
        items={props.items}
        mode={props.mode}
        query={props.query}
        atMessageStart={props.atMessageStart}
        lockedFromDollar={props.lockedFromDollar === true}
        scopeKey={props.scopeKey}
        providerName={props.providerName}
        presentation="sheet"
        emptyMessage={props.emptyMessage}
        onSelect={props.onSelect}
      />
    </Sheet>
  );
}
