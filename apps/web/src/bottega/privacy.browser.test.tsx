/**
 * [INPUT]: The Web client, a local environment fixture, and Chromium network events.
 * [OUTPUT]: Fails if a normal workspace view contacts another host, except for link icons.
 * [POS]: Daily browser coverage of the no-telemetry promise.
 * [PROTOCOL]: Update this header when making changes.
 */

import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import type { FakeDriver } from "../../test/fakeEnvironment";

declare module "vite-plus/test/browser" {
  interface BrowserCommands {
    startPrivacyAudit: () => Promise<void>;
    finishPrivacyAudit: () => Promise<string[]>;
  }
}

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

// Observe module startup too, and load the large lazy chat module before the test starts.
await commands.startPrivacyAudit();
const [
  { AppRoot },
  { startAppServices },
  { __setClientSettingsForTests },
  { ENVIRONMENT_ID, assistantItem, installFakeEnvironment, threadWithHistory },
] = await Promise.all([
  import("~/AppRoot"),
  import("~/appInit"),
  import("~/hooks/useSettings"),
  import("../../test/fakeEnvironment"),
  import("~/components/ChatView"),
  import("~/bottega/fonts/fonts.css"),
  import("~/index.css"),
]);

it("keeps normal Web client traffic on its own host", async () => {
  const initialLocation = window.location.href;
  const initialState: unknown = window.history.state;
  try {
    await page.viewport(1440, 900);
    const thread = threadWithHistory("privacy", 1);
    using _environment = installFakeEnvironment([
      {
        ...thread,
        items: [
          ...thread.items,
          assistantItem(
            thread.id,
            thread.runs[0]!.id,
            "link-in-privacy-thread",
            2,
            "[Example website](https://example.com)",
          ),
        ],
      },
    ]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
      language: "en",
    });
    window.history.replaceState(null, "", "/welcome");
    const router = startAppServices();
    await router.load();
    await using app = await render(<AppRoot router={router} />, {
      // AppRoot uses the router created by the renderer startup.
      router: false,
    });

    await expect.element(app.getByRole("heading", { name: "Welcome to Bottega" })).toBeVisible();
    await router.navigate({ to: "/" });
    await expect.element(app.getByTestId("composer-editor")).toBeVisible();
    const mod = navigator.platform.startsWith("Mac") ? "Meta" : "Control";
    await userEvent.keyboard(`{${mod}>}k{/${mod}}`);
    await expect.element(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
    await userEvent.keyboard("{Escape}");

    for (const [to, heading, level] of [
      ["/settings/general", "Display", 2],
      // bottega: /settings/connections redirects to unified Connect (/settings/access).
      ["/settings/connections", "Use this computer from anywhere", 1],
      ["/settings/labs", "Labs features are not stable", 2],
      ["/settings/diffs", "Diffs", 2],
      ["/settings/worktrees", "Branches", 2],
      ["/settings/scheduled-tasks", "Scheduled tasks", 2],
      ["/settings/about", "App", 2],
    ] as const) {
      await router.navigate({ to });
      await expect
        .element(app.getByRole("heading", { name: heading, exact: true, level }))
        .toBeVisible();
    }

    for (const entry of ["pull-requests", "issues"]) {
      await router.navigate({ to: "/apps/catalog/$entry", params: { entry } });
      await app.getByRole("button", { name: "Add to sidebar", exact: true }).click();
      await app.getByRole("link", { name: "Open", exact: true }).click();
      await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/${entry}`));
      await expect.element(app.getByRole("main")).toBeVisible();
    }

    await router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: thread.id },
    });
    await expect.element(app.getByRole("link", { name: "Example website" })).toBeVisible();
    await app.getByRole("button", { name: "Toggle right panel", exact: true }).click();
    await expect
      .element(app.getByRole("heading", { name: "Open a surface", exact: true }))
      .toBeVisible();

    await router.navigate({ to: "/guest" });
    expect(router.state.location.pathname).not.toBe("/guest");
    await expect.element(app.getByTestId("composer-editor")).toBeVisible();

    await router.navigate({ to: "/settings/general" });
    await app.getByRole("combobox", { name: "Language", exact: true }).click();
    await page.getByRole("option", { name: "中文（简体）", exact: true }).click();
    await expect.element(app.getByRole("combobox", { name: "语言", exact: true })).toBeVisible();
    await document.fonts.ready;
  } finally {
    window.history.replaceState(initialState, "", initialLocation);
    expect(await commands.finishPrivacyAudit(), "Unexpected Web client requests").toEqual([]);
  }
});
