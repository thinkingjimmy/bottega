import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const ENVIRONMENT_ID = vi.hoisted(() => "workstation");

vi.mock(import("~/state/presentation"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const actual = await original();
  const presentation = {
    entry: { target: { label: "workstation" } },
    connection: { phase: "connected" },
    serverConfig: {
      environment: { capabilities: { usagePriceOverrides: true, usageModelAliases: true } },
    },
  };
  return {
    ...actual,
    environmentPresentations: {
      ...actual.environmentPresentations,
      presentationsAtom: Atom.make(new Map([[ENVIRONMENT_ID, presentation]])) as never,
    },
  };
});
vi.mock(import("~/state/server"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const actual = await original();
  const settings = Atom.make({
    usagePriceOverrides: {
      "priced-model": { inputCostPerMillionTokens: 1, outputCostPerMillionTokens: 4 },
    },
    usageModelAliases: { "my-preview": "gpt-4o" },
  });
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      settingsValueAtom: (() => settings) as never,
    },
  };
});
vi.mock(import("~/state/session"), async (original) => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const actual = await original();
  const session = Atom.make(
    AsyncResult.success({ authenticated: true, scopes: ["settings:write"] }),
  );
  return {
    ...actual,
    environmentSession: {
      ...actual.environmentSession,
      sessionStateAtom: (() => session) as never,
    },
  };
});
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => vi.fn()) as never,
}));

import { UsagePriceOverrides } from "./UsagePriceOverrides";

const renderPrices = () => render(<UsagePriceOverrides usage={[]} />);

describe("UsagePriceOverrides", () => {
  it("leaves no pending change when a mapping goes back to its saved model", async () => {
    await using _screen = await renderPrices();
    const mapTo = page.getByLabelText("Map my-preview to model");
    await userEvent.clear(mapTo);
    await userEvent.type(page.getByLabelText("Input price for my-preview"), "2");
    await userEvent.type(mapTo, "gpt-4o");

    await expect
      .element(page.getByRole("button", { name: "Discard changes" }))
      .not.toBeInTheDocument();
    expect(page.getByRole("alert").elements()).toEqual([]);
    await expect
      .element(page.getByRole("button", { name: "Apply to All environments" }))
      .toBeEnabled();
  });

  it("asks for a model ID once a new row maps to a model", async () => {
    await using _screen = await renderPrices();
    await page.getByRole("button", { name: "Add model price" }).click();
    const modelId = page.getByLabelText("New model ID");
    await expect.element(modelId).toHaveValue("");

    expect(page.getByRole("alert").elements()).toEqual([]);
    await expect.element(modelId).not.toHaveAttribute("aria-invalid");

    await userEvent.type(page.getByLabelText("Map new model to model"), "gpt-4o");
    await expect.element(page.getByRole("alert")).toHaveTextContent("Enter a model ID.");
    await expect.element(modelId).toHaveAttribute("aria-invalid", "true");
  });
});
