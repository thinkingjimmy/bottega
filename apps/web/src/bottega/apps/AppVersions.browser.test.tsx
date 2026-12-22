/**
 * [INPUT]: An App with a current version and two older published versions.
 * [OUTPUT]: Checks the version list and the snapshot sent when the user restores an older version.
 * [POS]: Browser coverage for restoring a published version from the App dialog.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId, type AppVersion } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { appDetailFixture } from "./appFixtures";
import { appVersions, restoreApp, runAppCommand } from "./appRpc";
import { AppMenu } from "./appNavigation";

vi.mock("./appRpc", async () => {
  const { Atom } = await import("effect/reactivity");
  const permissionAtom = Atom.make(true);
  return {
    appVersions: vi.fn(),
    pinApp: { permissionAtom: () => permissionAtom },
    restoreApp: { permissionAtom: () => permissionAtom },
    runAppCommand: vi.fn(),
  };
});

it("lists published versions and restores the snapshot of the selected older version", async () => {
  const app = appDetailFixture({ appId: "ledger" });
  const environmentId = EnvironmentId.make("environment-1");
  const versions = [
    {
      version: 3,
      snapshotId: "snapshot-current",
      publishedAt: "2026-01-03T10:00:00.000Z",
      sourceThreadId: null,
      current: true,
    },
    {
      version: 2,
      snapshotId: "snapshot-expenses",
      publishedAt: "2026-01-02T10:00:00.000Z",
      sourceThreadId: null,
      current: false,
    },
    {
      version: 1,
      snapshotId: "snapshot-initial",
      publishedAt: "2026-01-01T10:00:00.000Z",
      sourceThreadId: null,
      current: false,
    },
  ] satisfies AppVersion[];
  vi.mocked(appVersions).mockReturnValue(Atom.make(AsyncResult.success(versions)));
  vi.mocked(runAppCommand).mockClear();

  await using screen = await render(
    <AppMenu app={app} environmentId={environmentId} beside={false} />,
  );
  using _confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

  await userEvent.click(screen.getByRole("button", { name: "App options for ledger" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Versions", exact: true }));

  const dialog = page.getByRole("dialog", { name: "Versions" });
  const versionRow = (version: number) =>
    dialog.getByRole("listitem").filter({
      has: page.getByText(`Version ${version}`, { exact: true }),
    });
  await expect.element(versionRow(3).getByText("Current", { exact: true })).toBeVisible();
  await expect.element(versionRow(2)).toBeVisible();
  await expect.element(versionRow(1)).toBeVisible();

  await userEvent.click(versionRow(2).getByRole("button", { name: "Restore", exact: true }));

  expect(runAppCommand).toHaveBeenCalledExactlyOnceWith(expect.anything(), restoreApp, {
    environmentId,
    input: { projectId: app.projectId, appId: app.appId, snapshotId: "snapshot-expenses" },
  });
});

it("hides the publishing conversation link when sourceThreadId does not exist in the current environment", async () => {
  const app = appDetailFixture({ appId: "ledger" });
  const environmentId = EnvironmentId.make("environment-migrated");
  const versions = [
    {
      version: 2,
      snapshotId: "snapshot-moved",
      publishedAt: "2026-01-03T10:00:00.000Z",
      sourceThreadId: ThreadId.make("thread-from-source-computer"),
      current: true,
    },
  ] satisfies AppVersion[];
  vi.mocked(appVersions).mockReturnValue(Atom.make(AsyncResult.success(versions)));

  await using screen = await render(
    <AppMenu app={app} environmentId={environmentId} beside={false} />,
  );

  await userEvent.click(screen.getByRole("button", { name: "App options for ledger" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Versions", exact: true }));

  const dialog = page.getByRole("dialog", { name: "Versions" });
  await expect.element(dialog.getByText("Version 2", { exact: true })).toBeVisible();
  await expect
    .element(dialog.getByRole("link", { name: "Publishing conversation" }))
    .not.toBeInTheDocument();
});
