/**
 * [INPUT]: Trigger items, trigger kind/mode/query, composer height/focus state, empty fallback message, editor blur callback, selection callback, and popover renderers.
 * [OUTPUT]: Adaptive `@`, `/`, and `$` menu switching between Liquid Glass popover, cramped 44pt Quick Strip, and latched native Inset Grouped sheet.
 * [POS]: Isolates Bottega's adaptive mobile trigger state and presentation routing from inherited `ComposerCommandPopover`.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ComposerTriggerMenuMode } from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import type { ComposerTriggerKind } from "@t3tools/shared/composerTrigger";
import { useState, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";

import { useBarInset } from "../../../components/ui/useBarInset";
import type { ComposerCommandItem } from "../../threads/composerCommandItem";
import { ComposerSlashMenu } from "../../threads/slashMenu/ComposerSlashMenu";
import { ComposerSlashSheet } from "../../threads/slashMenu/ComposerSlashSheet";
import { ComposerTriggerStrip } from "./ComposerTriggerStrip";
import { resolveComposerTriggerPresentation } from "./composerTriggerPresentation.logic";

export interface AdaptiveComposerTriggerMenuProps {
  readonly items: ReadonlyArray<ComposerCommandItem>;
  readonly triggerKind: ComposerTriggerKind | null;
  readonly mode: ComposerTriggerMenuMode;
  readonly query: string;
  readonly atMessageStart: boolean;
  readonly scopeKey: string;
  readonly providerName: string | undefined;
  readonly composerHeight: number;
  readonly editorFocused: boolean;
  readonly emptyMessage: string;
  readonly onDismissEditor?: (() => void) | undefined;
  readonly onSelect: (item: ComposerCommandItem) => void;
  readonly renderItem: (
    item: ComposerCommandItem,
    isLast: boolean,
    options?: { readonly trailingMeta?: string },
  ) => ReactNode;
  readonly renderPopoverSurface: (children: ReactNode) => ReactNode;
}

export function AdaptiveComposerTriggerMenu(props: AdaptiveComposerTriggerMenuProps) {
  const { height: windowHeight } = useWindowDimensions();
  const topBarInset = useBarInset();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const keyboardHeight = useKeyboardState((state) => state.height);
  const [sheetOpen, setSheetOpen] = useState(false);

  const triggerDismissKey = `${props.triggerKind ?? ""}:${props.query}`;
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  if (dismissedKey !== null && dismissedKey !== triggerDismissKey) {
    setDismissedKey(null);
  }

  const lockedFromDollar = props.triggerKind === "skill";
  const presentation = resolveComposerTriggerPresentation({
    windowHeight,
    topBarInset,
    composerHeight: props.composerHeight,
    keyboardVisible,
    keyboardHeight,
    query: props.query,
  });

  const isDismissed = dismissedKey === triggerDismissKey;
  // Auto-open and latch the native Inset Grouped sheet only when the composer itself is focused
  // so focusing another input (such as sidebar search in split view) never hijacks with a modal.
  if (
    props.editorFocused &&
    props.items.length > 0 &&
    !isDismissed &&
    !sheetOpen &&
    presentation.presentation === "sheet"
  ) {
    setSheetOpen(true);
  }

  const handleSelect = (item: ComposerCommandItem) => {
    if (sheetOpen) {
      setSheetOpen(false);
    }
    props.onSelect(item);
  };

  // Keep an already-open sheet mounted across transient empty refreshes until the user closes it
  // or the trigger changes.
  if (sheetOpen) {
    return (
      <ComposerSlashSheet
        items={props.items}
        mode={props.mode}
        query={props.query}
        atMessageStart={props.atMessageStart}
        lockedFromDollar={lockedFromDollar}
        scopeKey={props.scopeKey}
        providerName={props.providerName}
        emptyMessage={props.emptyMessage}
        onDismissEditor={props.onDismissEditor}
        onSelect={handleSelect}
        onClose={() => {
          setSheetOpen(false);
          setDismissedKey(triggerDismissKey);
        }}
      />
    );
  }

  if (isDismissed || props.items.length === 0) {
    return null;
  }

  // Cramped sheet presentation without composer focus stays hidden rather than rendering a clipped popover.
  if (presentation.presentation === "sheet") {
    return null;
  }

  if (presentation.presentation === "strip") {
    return (
      <ComposerTriggerStrip
        items={props.items}
        mode={props.mode}
        query={props.query}
        lockedFromDollar={lockedFromDollar}
        onSelect={handleSelect}
        onExpand={() => setSheetOpen(true)}
      />
    );
  }

  return props.renderPopoverSurface(
    <ComposerSlashMenu
      items={props.items}
      mode={props.mode}
      query={props.query}
      atMessageStart={props.atMessageStart}
      lockedFromDollar={lockedFromDollar}
      scopeKey={props.scopeKey}
      providerName={props.providerName}
      presentation="popover"
      maxHeight={presentation.maxPopoverHeight}
      onExpand={() => setSheetOpen(true)}
      onSelect={handleSelect}
      renderItem={props.renderItem}
    />,
  );
}
