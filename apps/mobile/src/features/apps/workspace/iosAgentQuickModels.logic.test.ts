/**
 * [INPUT]: Synthetic provider groups, favorites, active model state, and option choice lists.
 * [OUTPUT]: Unit tests for the iOS Agent sheet root quick-model selection and inline-segment rules.
 * [POS]: Verifies fallback, round-robin diversity, and truncation guards without rendering UI.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts";

import type { ModelOption, ProviderGroup } from "../../../lib/modelOptions";
import {
  canUseInlineSegmentedOption,
  resolveIosAgentHeaderTabsWidth,
  selectIosAgentQuickModels,
} from "./iosAgentQuickModels.logic";

function makeModel(
  provider: string,
  slug: string,
  overrides: Partial<ModelOption> = {},
): ModelOption {
  return {
    key: `${provider}:${slug}`,
    label: slug,
    subtitle: "",
    providerKey: provider,
    providerLabel: provider,
    providerDriver: provider,
    isDefault: false,
    isLegacy: false,
    capabilities: null,
    selection: {
      instanceId: ProviderInstanceId.make(provider),
      model: slug,
    },
    ...overrides,
  };
}

describe("selectIosAgentQuickModels", () => {
  it("fills up to 6 models with active, provider defaults, and round-robin fallbacks when there are no favorites", () => {
    const claudeOpus = makeModel("claude", "opus", { isDefault: true });
    const claudeSonnet = makeModel("claude", "sonnet");
    const claudeHaiku = makeModel("claude", "haiku");
    const claudeLegacy = makeModel("claude", "legacy", { isLegacy: true });
    const codexGpt = makeModel("codex", "gpt-5.4", { isDefault: true });
    const codexMini = makeModel("codex", "gpt-5.4-mini");
    const antiPro = makeModel("antigravity", "gemini-pro", { isDefault: true });
    const antiFlash = makeModel("antigravity", "gemini-flash");

    const groups: ProviderGroup[] = [
      {
        providerKey: "claude",
        providerLabel: "Claude",
        models: [claudeOpus, claudeSonnet, claudeHaiku, claudeLegacy],
      },
      {
        providerKey: "codex",
        providerLabel: "Codex",
        models: [codexGpt, codexMini],
      },
      {
        providerKey: "antigravity",
        providerLabel: "Antigravity",
        models: [antiPro, antiFlash],
      },
    ];

    const result = selectIosAgentQuickModels({
      providerGroups: groups,
      favoriteKeys: new Set(),
      isDisplayed: (m) => m.key === claudeOpus.key,
    });

    expect(result.hasFavorites).toBe(false);
    expect(result.currentUnfavorited).toBeNull();
    expect(result.totalCount).toBe(7);
    expect(result.models.map((m) => m.key)).toEqual([
      claudeOpus.key,
      codexGpt.key,
      antiPro.key,
      claudeSonnet.key,
      codexMini.key,
      antiFlash.key,
    ]);
  });

  it("shows only favorited models without padding defaults, and surfaces an unfavorited active model separately", () => {
    const fav1 = makeModel("claude", "fav-1", { isDefault: true });
    const fav2 = makeModel("codex", "fav-2");
    const nonFav1 = makeModel("codex", "other-1", { isDefault: true });
    const activeNonFav = makeModel("antigravity", "active-model", { isDefault: true });
    const groups: ProviderGroup[] = [
      { providerKey: "claude", providerLabel: "Claude", models: [fav1] },
      { providerKey: "codex", providerLabel: "Codex", models: [fav2, nonFav1] },
      { providerKey: "antigravity", providerLabel: "Antigravity", models: [activeNonFav] },
    ];

    const withActiveFav = selectIosAgentQuickModels({
      providerGroups: groups,
      favoriteKeys: new Set([fav1.key, fav2.key]),
      isDisplayed: (m) => m.key === fav1.key,
    });
    expect(withActiveFav.hasFavorites).toBe(true);
    expect(withActiveFav.currentUnfavorited).toBeNull();
    expect(withActiveFav.models.map((m) => m.key)).toEqual([fav1.key, fav2.key]);

    const withUnfavoritedActive = selectIosAgentQuickModels({
      providerGroups: groups,
      favoriteKeys: new Set([fav1.key, fav2.key]),
      isDisplayed: (m) => m.key === activeNonFav.key,
    });
    expect(withUnfavoritedActive.hasFavorites).toBe(true);
    expect(withUnfavoritedActive.currentUnfavorited?.key).toBe(activeNonFav.key);
    expect(withUnfavoritedActive.models.map((m) => m.key)).toEqual([fav1.key, fav2.key]);
  });

  it("keeps the active favorited model visible when favorites exceed the cap", () => {
    const favs = Array.from({ length: 8 }, (_, i) => makeModel("claude", `fav-${i}`));
    const groups: ProviderGroup[] = [
      { providerKey: "claude", providerLabel: "Claude", models: favs },
    ];

    const result = selectIosAgentQuickModels({
      providerGroups: groups,
      favoriteKeys: new Set(favs.map((m) => m.key)),
      isDisplayed: (m) => m.key === favs[7]!.key,
      limit: 6,
    });

    expect(result.hasFavorites).toBe(true);
    expect(result.currentUnfavorited).toBeNull();
    expect(result.models).toHaveLength(6);
    expect(result.models[0]?.key).toBe(favs[0]?.key);
    expect(result.models[5]?.key).toBe(favs[7]?.key);
  });

  it("excludes hidden, unavailable, and unavailable-subprovider models", () => {
    const ok = makeModel("fx", "ok", { subtitle: "OpenAI" });
    const hidden = makeModel("fx", "hidden", { isHidden: true });
    const unavailable = makeModel("fx", "down", { isUnavailable: true });
    const signedOut = makeModel("fx", "grok", { subtitle: "Grok" });

    const result = selectIosAgentQuickModels({
      providerGroups: [
        {
          providerKey: "fx",
          providerLabel: "fx",
          models: [ok, hidden, unavailable, signedOut],
          subProviders: [{ name: "Grok", unavailableReason: "Signed out" }],
        },
      ],
      favoriteKeys: new Set([signedOut.key]),
      isDisplayed: (m) => m.key === ok.key,
    });

    expect(result.hasFavorites).toBe(false);
    expect(result.totalCount).toBe(1);
    expect(result.models.map((m) => m.key)).toEqual([ok.key]);
  });
});

describe("canUseInlineSegmentedOption", () => {
  it("allows up to 4 concise choices and falls back to menu for long or prompt-controlled options", () => {
    expect(
      canUseInlineSegmentedOption(
        [{ label: "Low" }, { label: "Medium" }, { label: "High" }, { label: "Max" }],
        false,
      ),
    ).toBe(true);
    expect(
      canUseInlineSegmentedOption(
        [{ label: "低" }, { label: "中" }, { label: "高" }, { label: "最高" }],
        false,
      ),
    ).toBe(true);
    expect(canUseInlineSegmentedOption([{ label: "Low" }, { label: "High" }], true)).toBe(false);
    expect(
      canUseInlineSegmentedOption(
        [
          { label: "Low" },
          { label: "Medium" },
          { label: "High" },
          { label: "XHigh" },
          { label: "Max" },
        ],
        false,
      ),
    ).toBe(false);
    expect(
      canUseInlineSegmentedOption(
        [{ label: "Very conservative" }, { label: "Maximum reasoning" }],
        false,
      ),
    ).toBe(false);
  });
});

describe("resolveIosAgentHeaderTabsWidth", () => {
  it("keeps short two-tab labels compact and expands smoothly when usage shows a percentage", () => {
    expect(resolveIosAgentHeaderTabsWidth("模型", "用量")).toBe(156);
    expect(resolveIosAgentHeaderTabsWidth("Models", "Usage")).toBe(162);
    expect(resolveIosAgentHeaderTabsWidth("模型", "用量 42%")).toBeGreaterThan(156);
    expect(resolveIosAgentHeaderTabsWidth("Models", "Usage 100%")).toBeLessThanOrEqual(224);
  });
});
