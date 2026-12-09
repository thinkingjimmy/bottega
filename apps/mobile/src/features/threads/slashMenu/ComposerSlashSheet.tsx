/**
 * [INPUT]: Trigger menu items, trigger kind/mode/query metadata, provider name, loading flag, empty message, search change handler, editor blur handler, selection handler, and close callback.
 * [OUTPUT]: A searchable expanded Inset Grouped native sheet that browses `@`, `/`, or `$` items across iOS and Android.
 * [POS]: Opened automatically on cramped triggers or on demand via the Expand button, blurring the custom native composer editor while open.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  composerTriggerCategoryLabel,
  type ComposerTriggerMenuMode,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import type { ComposerTriggerKind } from "@t3tools/shared/composerTrigger";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent } from "react";
import { KeyboardController } from "react-native-keyboard-controller";

// bottega: Delegate native sheet chrome, bottom search bar, stale-file filtering, and query normalization to Bottega's composer module.
import { ComposerTriggerSheet } from "../../apps/composer/ComposerTriggerSheet";
import {
  normalizeComposerSheetSearchQuery,
  resolveComposerSheetVisibleItems,
} from "../../apps/composer/composerTriggerSheetSearch.logic";
import type { ComposerCommandItem } from "../composerCommandItem";
import { ComposerSlashMenu } from "./ComposerSlashMenu";

export function ComposerSlashSheet(props: {
  readonly items: readonly ComposerCommandItem[];
  readonly triggerKind: ComposerTriggerKind | null;
  readonly mode: ComposerTriggerMenuMode;
  readonly query: string;
  readonly atMessageStart: boolean;
  readonly lockedFromDollar?: boolean;
  readonly scopeKey: string;
  readonly providerName: string | undefined;
  readonly isLoading?: boolean | undefined;
  readonly emptyMessage?: string | undefined;
  readonly onChangeQuery: (query: string) => void;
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

  const searchPlaceholder = props.lockedFromDollar
    ? gt`Search skills`
    : props.mode === "mention"
      ? gt`Search references & skills`
      : gt`Search commands`;

  // bottega: Keep raw user text in the search field while passing normalized query and pending-safe items to the directory.
  const directoryQuery = normalizeComposerSheetSearchQuery(props.triggerKind, props.query);
  const visibleItems = resolveComposerSheetVisibleItems(props.items, {
    mode: props.mode,
    isLoading: props.isLoading === true,
  });

  return (
    <ComposerTriggerSheet
      title={title}
      searchQuery={props.query}
      searchPlaceholder={searchPlaceholder}
      clearSearchAccessibilityLabel={gt`Clear search`}
      onChangeSearchQuery={props.onChangeQuery}
      onClose={props.onClose}
      renderContent={({ bottomContentInset }) => (
        <ComposerSlashMenu
          items={visibleItems}
          mode={props.mode}
          query={directoryQuery}
          atMessageStart={props.atMessageStart}
          lockedFromDollar={props.lockedFromDollar === true}
          scopeKey={props.scopeKey}
          providerName={props.providerName}
          presentation="sheet"
          bottomContentInset={bottomContentInset}
          emptyMessage={props.emptyMessage}
          onSelect={props.onSelect}
        />
      )}
    />
  );
}
