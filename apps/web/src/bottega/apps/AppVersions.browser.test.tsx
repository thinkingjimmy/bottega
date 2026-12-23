/**
 * [INPUT]: An App with published versions referencing live, older settled, and migrated conversations.
 * [OUTPUT]: Checks version restore and verifies publishing conversation links stay visible for older settled threads while hiding missing migrated thread references.
 * [POS]: Browser coverage for restoring a published version and verifying sourceThreadId links in AppOptions.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { AppVersion } from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { appDetailFixture } from "./appFixtures";
import { appVersions, restoreApp, runAppCommand } from "./appRpc";
import { AppMenu } from "./appNavigation";

const mockState = vi.hoisted(() => ({
  familyThreadsById: new Map<
    string,
    ReadonlyArray<{ readonly id: ThreadId; readonly deletedAt: string | null }>
  >(),
}));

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

vi.mock("~/state/threads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/state/threads")>();
  const { AsyncResult, Atom } = await import("effect/reactivity");
  return {
    ...actual,
    threadFamilies: {
      ...actual.threadFamilies,
      familyAtom: ((_: EnvironmentId, threadId: ThreadId) =>
        Atom.make(
          AsyncResult.success({
            threads: mockState.familyThreadsById.get(threadId) ?? [],
          }),
        )) as never,
    },
  };
});

it("lists published versions and restores the snapshot of the selected older version", async () => {
  mockState.familyThreadsById.clear();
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

it("keeps publishing conversation links for older settled threads absent from the shell while hiding missing migrated links", async () => {
  mockState.familyThreadsById.clear();
  const olderSettledId = ThreadId.make("thread-older-settled");
  const missingMigratedId = ThreadId.make("thread-from-source-computer");
  mockState.familyThreadsById.set(olderSettledId, [{ id: olderSettledId, deletedAt: null }]);

  const app = appDetailFixture({ appId: "ledger" });
  const environmentId = EnvironmentId.make("environment-migrated");
  const versions = [
    {
      version: 3,
      snapshotId: "snapshot-older-settled",
      publishedAt: "2026-01-04T10:00:00.000Z",
      sourceThreadId: olderSettledId,
      current: true,
    },
    {
      version: 2,
      snapshotId: "snapshot-moved",
      publishedAt: "2026-01-03T10:00:00.000Z",
      sourceThreadId: missingMigratedId,
      current: false,
    },
  ] satisfies AppVersion[];
  vi.mocked(appVersions).mockReturnValue(Atom.make(AsyncResult.success(versions)));

  await using screen = await render(
    <AppMenu app={app} environmentId={environmentId} beside={false} />,
  );

  await userEvent.click(screen.getByRole("button", { name: "App options for ledger" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Versions", exact: true }));

  const dialog = page.getByRole("dialog", { name: "Versions" });
  const versionRow = (version: number) =>
    dialog.getByRole("listitem").filter({
      has: page.getByText(`Version ${version}`, { exact: true }),
    });
  await expect
    .element(versionRow(3).getByRole("link", { name: "Publishing conversation" }))
    .toBeVisible();
  await expect
    .element(versionRow(2).getByRole("link", { name: "Publishing conversation" }))
    .not.toBeInTheDocument();
});
