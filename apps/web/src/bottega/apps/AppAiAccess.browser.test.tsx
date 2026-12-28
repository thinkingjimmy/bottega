/**
 * [INPUT]: A local environment with synthetic Agent model descriptors and host preflight responses.
 * [OUTPUT]: Browser coverage for the App picker, visible account notice and activation gate.
 * [POS]: Exercises the same composer primitives as the settings dialog without a live connection.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId, ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { AppAiSelection, AppAiDocument } from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { useState, createRef } from "react";
import { expect, it } from "vite-plus/test";
import { userEvent, page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { AiNotice } from "./AppAiAccess";
import { AppAiPicker } from "./authoring/AppAiModelChoice";
import { mayForwardAppAi } from "./appAiVisibility.logic";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { AppAiChoices } from "@t3tools/contracts/bottega";

const environmentId = EnvironmentId.make("env");
const instanceId = ProviderInstanceId.make("codex");
const target: AppAiDocument = {
  ref: { kind: "project", projectId: ProjectId.make("proj"), appId: "notes" },
  version: { activationId: "activation", snapshotId: "snapshot", grantRevision: null },
};
const binding: AppAiSelection = {
  access: "none",
  reason: "api_fallback",
  configuration: "opaque",
  provider: "Codex",
  account: "an-unusually-long-but-distinct-account-for-the-panel@example.test",
  expectedSelection: { instanceId, model: "first", selectionRevision: "revision" },
};
const inventory: ServerProvider[] = [
  {
    instanceId,
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-28T00:00:00Z",
    slashCommands: [],
    skills: [],
    models: ["first", "second", "unavailable"].map((slug) => ({
      slug,
      name: slug + " model",
      isCustom: false,
      capabilities: {},
    })),
  },
];

const choices: AppAiChoices = ["first", "second"].map((model) => ({
  model,
  instanceId,
  descriptors: [
    {
      id: "reasoningEffort",
      label: "Reasoning",
      type: "select",
      currentValue: "high",
      options: [
        { id: "high", label: "High" },
        { id: "low", label: "Low" },
      ],
    },
    {
      id: "serviceTier",
      label: "Speed",
      type: "select",
      currentValue: "default",
      options: [
        { id: "default", label: "Standard" },
        { id: "priority", label: "Fast" },
      ],
    },
  ],
}));
it("wraps the rendered destination in a 320px panel and distinguishes input from project read", async () => {
  const container = createRef<HTMLDivElement>();
  await using screen = await render(
    <div style={{ width: 320 }}>
      <AiNotice
        container={container}
        unavailable={false}
        targets={[
          binding,
          {
            ...binding,
            access: "read-project",
            expectedSelection: { ...binding.expectedSelection, model: "second" },
          },
        ]}
      />
    </div>,
  );
  await expect.element(screen.getByRole("status")).toBeVisible();
  expect(screen.getByRole("status").element().textContent).toContain(binding.account);
  await expect.element(screen.getByText("Input only")).toBeVisible();
  await expect.element(screen.getByText("Project access")).toBeVisible();
  expect(container.current!.scrollWidth).toBeLessThanOrEqual(320);
});
it("withholds the callback before paint and while the host notice is hidden", async () => {
  const container = createRef<HTMLDivElement>();
  const frame = createRef<HTMLIFrameElement>();
  await using screen = await render(
    <div>
      <AiNotice container={container} targets={[binding]} unavailable={false} />
      <iframe title="app" ref={frame} sandbox="allow-scripts" />
    </div>,
  );
  await expect.element(screen.getByRole("status")).toBeVisible();
  expect(mayForwardAppAi(frame.current, false, true, null)).toBe(false);
  expect(mayForwardAppAi(frame.current, true, true, container.current)).toBe(false);
  expect(mayForwardAppAi(frame.current, false, true, container.current)).toBe(true);
  screen.getByRole("status").element().setAttribute("hidden", "");
  expect(mayForwardAppAi(frame.current, false, true, container.current)).toBe(false);
});
it("uses the composer picker, excludes unavailable models and resets the saved override", async () => {
  let saved: ModelSelection | null = null;
  const read = () => saved;
  function Picker() {
    const [selection, select] = useState<ModelSelection | null>(null);
    return (
      <AppAiPicker
        environmentId={environmentId}
        target={target}
        pending={false}
        disabled={false}
        failed={false}
        providers={inventory}
        settings={DEFAULT_UNIFIED_SETTINGS}
        data={{ status: "ok", aiModelSelection: selection, choices, selections: [binding] }}
        save={(next) => {
          saved = next;
          select(next);
        }}
      />
    );
  }
  await using screen = await render(
    <div style={{ width: 320 }}>
      <Picker />
    </div>,
  );
  await userEvent.click(screen.getByText("Automatic"));
  await expect.element(page.getByRole("option", { name: /unavailable/i })).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("option", { name: /second/i }));
  await expect.element(screen.getByRole("button", { name: "Reset to automatic" })).toBeVisible();
  expect(read()).toMatchObject({ instanceId, model: "second" });
  await expect.element(page.getByRole("slider", { name: "Reasoning effort" })).toBeVisible();
  await userEvent.click(page.getByRole("radio", { name: "Fast" }));
  expect(read()?.options).toContainEqual({ id: "serviceTier", value: "priority" });
  await userEvent.keyboard("{Escape}");
  await userEvent.click(screen.getByRole("button", { name: "Reset to automatic" }));
  await expect.element(screen.getByText("Automatic")).toBeVisible();
  expect(read()).toBeNull();
});
