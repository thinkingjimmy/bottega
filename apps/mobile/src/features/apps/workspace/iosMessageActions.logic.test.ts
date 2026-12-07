/**
 * [INPUT]: Platform identifiers and Android control metrics.
 * [OUTPUT]: Unit tests for iOS message footer button sizing and flush-edge inset geometry.
 * [POS]: Verifies iOS message footer glyphs align flush with message text/bubble edges while keeping Android untouched.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";

import { IOS_MESSAGE_ACTION_METRICS, resolveMessageActionMetrics } from "./iosMessageActions.logic";

describe("resolveMessageActionMetrics", () => {
  it("uses larger iOS buttons and computes the exact half-gutter edge inset for flush alignment", () => {
    const metrics = resolveMessageActionMetrics("ios", { button: 48, icon: 16 });
    expect(metrics).toEqual(IOS_MESSAGE_ACTION_METRICS);
    expect(metrics.icon).toBe(16);
    expect(metrics.button).toBe(34);
    expect(metrics.edgeInset).toBe((metrics.button - metrics.icon) / 2);
  });

  it("keeps Android control sizing and leaves its edge alignment unchanged", () => {
    expect(resolveMessageActionMetrics("android", { button: 48, icon: 16 })).toEqual({
      button: 48,
      icon: 16,
      edgeInset: 0,
    });
  });
});
