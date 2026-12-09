/**
 * [INPUT]: A sync key and dismissal callback matching the iOS observer contract.
 * [OUTPUT]: No-op component on non-iOS platforms.
 * [POS]: Keeps platform-specific iOS UISearchController dismissal observation out of Android and web bundles.
 * [PROTOCOL]: Update this header when making changes.
 */

export interface NativeSearchDismissEvent {
  readonly text: string;
}

export function NativeSearchDismissObserver(_props: {
  readonly syncKey: string;
  readonly onDismiss?: (event: NativeSearchDismissEvent) => void;
}) {
  return null;
}
