/**
 * [INPUT]: Synthetic provider groups, favorites, active model state, and option descriptors.
 * [OUTPUT]: Unit tests for the iOS Agent sheet root quick-model selection, option localization, and header sizing.
 * [POS]: Verifies fallback, round-robin diversity, option label unification, and tab sizing without rendering UI.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import type { ProviderOptionDescriptor } from "@t3tools/contracts/model";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { mSource, type M } from "gt-react-native";

import type { ModelOption, ProviderGroup } from "../../../lib/modelOptions";
import {
  localizeIosAgentOptionChoiceLabel,
  localizeIosAgentOptionLabel,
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
    slug,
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

describe("localizeIosAgentOptionLabel", () => {
  const taggedResolve = ((message, values) => `[i18n:${mSource(message, values)}]`) as M;

  it("unifies reasoning titles across Codex, Claude, and ACP thought-level descriptors", () => {
    const codexReasoning: ProviderOptionDescriptor = {
      id: "reasoningEffort",
      label: "Reasoning",
      type: "select",
      options: [{ id: "high", label: "High" }],
    };
    const geminiThinking: ProviderOptionDescriptor = {
      id: "thinking_level",
      label: "Thinking Level",
      type: "select",
      role: "reasoning",
      options: [{ id: "extra", label: "Extra" }],
    };
    const thinkingToggle: ProviderOptionDescriptor = {
      id: "thinking",
      label: "Thinking",
      type: "boolean",
      currentValue: true,
    };

    expect(localizeIosAgentOptionLabel(codexReasoning, taggedResolve)).toBe(
      "[i18n:Reasoning strength]",
    );
    expect(localizeIosAgentOptionLabel(geminiThinking, taggedResolve)).toBe(
      "[i18n:Reasoning strength]",
    );
    expect(localizeIosAgentOptionLabel(thinkingToggle, taggedResolve)).toBe("[i18n:Reasoning]");
  });

  it("localizes built-in option names and preserves custom provider option labels", () => {
    const speed: ProviderOptionDescriptor = {
      id: "serviceTier",
      label: "Service Tier",
      type: "select",
      options: [{ id: "default", label: "Standard" }],
    };
    const fastMode: ProviderOptionDescriptor = {
      id: "fastMode",
      label: "Fast Mode",
      type: "boolean",
    };
    const contextWindow: ProviderOptionDescriptor = {
      id: "contextWindow",
      label: "Context Window",
      type: "select",
      options: [{ id: "1m", label: "1M" }],
    };
    const sessionMode: ProviderOptionDescriptor = {
      id: "_t3/session-mode",
      label: "Mode",
      type: "select",
      role: "mode",
      options: [{ id: "code", label: "Code" }],
    };
    const customOption: ProviderOptionDescriptor = {
      id: "cyberAccessProgram",
      label: "Cyber Access",
      type: "select",
      options: [{ id: "standard", label: "Standard" }],
    };

    expect(localizeIosAgentOptionLabel(speed, taggedResolve)).toBe("[i18n:Speed]");
    expect(localizeIosAgentOptionLabel(fastMode, taggedResolve)).toBe("[i18n:Fast Mode]");
    expect(localizeIosAgentOptionLabel(contextWindow, taggedResolve)).toBe("[i18n:Context window]");
    expect(localizeIosAgentOptionLabel(sessionMode, taggedResolve)).toBe("[i18n:Mode]");
    expect(localizeIosAgentOptionLabel(customOption, taggedResolve)).toBe("Cyber Access");
  });
});

describe("localizeIosAgentOptionChoiceLabel", () => {
  const taggedResolve = ((message, values) => `[i18n:${mSource(message, values)}]`) as M;

  it("localizes standard reasoning and speed choice tokens while preserving custom labels", () => {
    const reasoning: ProviderOptionDescriptor = {
      id: "thinking_level",
      label: "Thinking Level",
      type: "select",
      role: "reasoning",
      options: [],
    };
    const speed: ProviderOptionDescriptor = {
      id: "serviceTier",
      label: "Service Tier",
      type: "select",
      options: [],
    };
    const custom: ProviderOptionDescriptor = {
      id: "cyberAccessProgram",
      label: "Cyber Access",
      type: "select",
      options: [],
    };

    expect(
      localizeIosAgentOptionChoiceLabel(reasoning, { id: "low", label: "Low" }, taggedResolve),
    ).toBe("[i18n:Low]");
    expect(
      localizeIosAgentOptionChoiceLabel(reasoning, { id: "extra", label: "Extra" }, taggedResolve),
    ).toBe("[i18n:Extra]");
    expect(
      localizeIosAgentOptionChoiceLabel(
        reasoning,
        { id: "xhigh", label: "Extra High" },
        taggedResolve,
      ),
    ).toBe("[i18n:Extra High]");
    expect(
      localizeIosAgentOptionChoiceLabel(reasoning, { id: "xhigh", label: "xhigh" }, taggedResolve),
    ).toBe("[i18n:Extra High]");
    expect(
      localizeIosAgentOptionChoiceLabel(
        reasoning,
        { id: "ultracode", label: "Ultracode" },
        taggedResolve,
      ),
    ).toBe("Ultracode");
    expect(
      localizeIosAgentOptionChoiceLabel(
        reasoning,
        { id: "high", label: "High (2x cost)" },
        taggedResolve,
      ),
    ).toBe("High (2x cost)");
    expect(
      localizeIosAgentOptionChoiceLabel(speed, { id: "default", label: "Standard" }, taggedResolve),
    ).toBe("[i18n:Standard]");
    expect(
      localizeIosAgentOptionChoiceLabel(speed, { id: "fast", label: "Fast" }, taggedResolve),
    ).toBe("[i18n:Fast]");
    expect(
      localizeIosAgentOptionChoiceLabel(
        speed,
        { id: "ultrafast", label: "Ultrafast" },
        taggedResolve,
      ),
    ).toBe("[i18n:Ultrafast]");
    expect(
      localizeIosAgentOptionChoiceLabel(custom, { id: "high", label: "High" }, taggedResolve),
    ).toBe("High");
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
