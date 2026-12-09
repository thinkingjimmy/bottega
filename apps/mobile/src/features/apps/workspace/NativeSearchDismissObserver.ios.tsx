/**
 * [INPUT]: A sync key that updates with search state and a dismissal callback.
 * [OUTPUT]: Zero-size native UIKit observer view that reports UISearchController dismissal on visible screens.
 * [POS]: Recovers iOS 27 integrated search close-button dismissal where UIKit skips UISearchBarDelegate callbacks.
 * [PROTOCOL]: Update this header when making changes.
 */

import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

export interface NativeSearchDismissEvent {
  readonly text: string;
}

interface ObserverProps extends ViewProps {
  readonly syncKey: string;
  readonly onSearchDismiss?: (event: NativeSyntheticEvent<NativeSearchDismissEvent>) => void;
}

function resolveObserver() {
  try {
    const module = requireOptionalNativeModule<{
      readonly ViewPrototypes?: { readonly T3NativeControls_SearchDismissObserver?: unknown };
    }>("T3NativeControls");
    if (!module?.ViewPrototypes?.T3NativeControls_SearchDismissObserver) return null;
    return requireNativeView<ObserverProps>("T3NativeControls", "SearchDismissObserver");
  } catch {
    return null;
  }
}
const Observer = resolveObserver();

export function NativeSearchDismissObserver(props: {
  readonly syncKey: string;
  readonly onDismiss?: (event: NativeSearchDismissEvent) => void;
}) {
  return Observer ? (
    <Observer
      collapsable={false}
      pointerEvents="none"
      syncKey={props.syncKey}
      onSearchDismiss={
        props.onDismiss ? (event) => props.onDismiss?.(event.nativeEvent) : undefined
      }
      style={{ position: "absolute", width: 0, height: 0 }}
    />
  ) : null;
}
