/**
 * [INPUT]: AppPanelSurfaces with two App surfaces and a changing active surface.
 * [OUTPUT]: Checks that an inactive App surface stays mounted so its frame keeps the user's draft.
 * [POS]: Browser coverage for the panel mount retention that draft survival depends on.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { AppPanelSurfaces } from "./AppPage";
import { appSurface } from "./appFixtures.ts";

vi.mock("./AppFrame", () => ({
  AppFrame: ({ app }: { app: { appId: string } }) => (
    <div data-testid="app-frame" data-app-id={app.appId} />
  ),
}));
vi.mock("./AppProblem", () => ({
  AppProblemIndicator: () => null,
  appReloadKey: () => "reload-key",
}));
vi.mock("./appNavigation", async () => {
  const { appDetailFixture } = await import("./appFixtures.ts");
  return {
    AppMenu: () => null,
    useAppDetail: (app: { appId: string }) => ({
      target: null,
      detail: { data: appDetailFixture(app) },
    }),
  };
});
vi.mock("./appRpc", () => ({
  runAppCommand: vi.fn(),
  getAppAccess: vi.fn(),
}));

const threadRef = scopeThreadRef(EnvironmentId.make("environment-1"), ThreadId.make("thread-1"));

const surface = appSurface;

it("keeps every App surface mounted while another tab is selected, so a draft survives the switch", async () => {
  await using screen = await render(
    <AppPanelSurfaces
      surfaces={[surface("ledger"), surface("notes")]}
      activeSurfaceId="app:project-1:ledger"
      threadRef={threadRef}
    />,
  );

  const frames = () => Array.from(screen.container.querySelectorAll('[data-testid="app-frame"]'));
  const wrapperOf = (frame: Element) => frame.parentElement!.parentElement!;
  expect(frames()).toHaveLength(2);
  const ledgerFrame = frames().find((frame) => frame.getAttribute("data-app-id") === "ledger")!;
  const notesFrame = frames().find((frame) => frame.getAttribute("data-app-id") === "notes")!;
  expect(wrapperOf(ledgerFrame).hidden).toBe(false);
  expect(wrapperOf(notesFrame).hidden).toBe(true);

  await screen.rerender(
    <AppPanelSurfaces
      surfaces={[surface("ledger"), surface("notes")]}
      activeSurfaceId="app:project-1:notes"
      threadRef={threadRef}
    />,
  );

  // The same elements are still in the document — the iframe inside was never detached,
  // so the document holding the user's draft is alive.
  expect(frames()).toHaveLength(2);
  expect(screen.container.contains(ledgerFrame)).toBe(true);
  expect(screen.container.contains(notesFrame)).toBe(true);
  expect(wrapperOf(ledgerFrame).hidden).toBe(true);
  expect(wrapperOf(notesFrame).hidden).toBe(false);
});

it("keeps the App surfaces mounted when no surface is selected, as a collapsed panel does", async () => {
  await using screen = await render(
    <AppPanelSurfaces
      surfaces={[surface("ledger")]}
      activeSurfaceId="app:project-1:ledger"
      threadRef={threadRef}
    />,
  );
  const frame = screen.container.querySelector('[data-testid="app-frame"]')!;
  expect(frame).not.toBeNull();

  await screen.rerender(
    <AppPanelSurfaces
      surfaces={[surface("ledger")]}
      activeSurfaceId={null}
      threadRef={threadRef}
    />,
  );

  expect(screen.container.contains(frame)).toBe(true);
  expect(frame.parentElement!.parentElement!.hidden).toBe(true);
});
