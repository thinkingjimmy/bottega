/**
 * [INPUT]: The active mobile platform and Android dynamic control metrics.
 * [OUTPUT]: Message footer action button/icon sizing and horizontal edge-alignment inset.
 * [POS]: Keeps iOS message footer glyphs comfortably sized and flush with message edges.
 * [PROTOCOL]: Update this header when making changes.
 */

export interface MessageActionMetrics {
  readonly button: number;
  readonly icon: number;
  /** Horizontal inset inside each square button around its centered glyph, used to flush-align edge icons. */
  readonly edgeInset: number;
}

export const IOS_MESSAGE_ACTION_METRICS: MessageActionMetrics = {
  button: 34,
  icon: 16,
  edgeInset: (34 - 16) / 2,
};

export function resolveMessageActionMetrics(
  platform: string,
  android: { readonly button: number; readonly icon: number },
): MessageActionMetrics {
  if (platform === "android") {
    return { button: android.button, icon: android.icon, edgeInset: 0 };
  }
  return IOS_MESSAGE_ACTION_METRICS;
}
