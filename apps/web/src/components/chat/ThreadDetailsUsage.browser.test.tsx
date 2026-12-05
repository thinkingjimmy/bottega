import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));

import "~/index.css";
import { render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { ThreadDetailsUsage } from "./ThreadDetailsUsage";

const instanceId = ProviderInstanceId.make("codex");
const codex = (usageLimits: unknown) =>
  ({
    instanceId,
    driver: "codex",
    enabled: true,
    auth: { status: "authenticated", label: "ChatGPT Plus" },
    usageLimits,
  }) as unknown as ServerProvider;

const details = (provider: ServerProvider) => (
  <RegistryContext.Provider value={appAtomRegistry}>
    <ThreadDetailsUsage
      environmentId={EnvironmentId.make("primary")}
      providerInstanceId={instanceId}
      model={null}
      providers={[provider]}
      sources={[]}
    />
  </RegistryContext.Provider>
);

it("reads like the composer popover: the plan in the heading and the room left on each row", async () => {
  await using _screen = await render(
    details(
      codex({
        checkedAt: "2026-12-01T00:00:00.000Z",
        windows: [
          {
            id: "weekly",
            kind: "weekly",
            label: "Weekly",
            usedPercent: 37,
            resetsAt: "2099-01-01T00:00:00.000Z",
          },
        ],
      }),
    ),
  );
  await expect.element(page.getByText("Usage · ChatGPT Plus")).toBeVisible();
  await expect.element(page.getByText("Weekly · 63% left")).toBeVisible();
  await expect.element(page.getByRole("link", { name: "Open usage" })).toBeVisible();
});

it("asks for usage access from its status", async () => {
  await using _screen = await render(
    details(codex({ checkedAt: "2026-12-01T00:00:00.000Z", windows: [], needsUsageAccess: true })),
  );
  await page.getByRole("button", { name: "Needs permission" }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
});
