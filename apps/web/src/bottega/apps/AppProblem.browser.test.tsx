/**
 * [INPUT]: An App with and without runtime errors in its history.
 * [OUTPUT]: Checks the error mark appears only with errors and its popover lists them.
 * [POS]: Browser coverage for AppProblemIndicator.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { AppErrorReport } from "@t3tools/contracts/bottega";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { AppProblemIndicator } from "./AppProblem";

const errorsAtom = vi.hoisted(() => {
  return { current: undefined as unknown };
});
vi.mock("./appRpc", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    appErrors: vi.fn(() => errorsAtom.current),
    clearAppErrors: { permissionAtom: () => Atom.make(true) },
    runAppCommand: vi.fn(),
  };
});
vi.mock("./appNavigation", async () => {
  const { appDetailFixture } = await import("./appFixtures.ts");
  return {
    useAppDetail: (app: { appId: string }) => ({
      target: null,
      detail: { data: appDetailFixture(app) },
    }),
  };
});
vi.mock("./authoring/useEditApp", () => ({ useEditApp: () => ({ available: false }) }));

const environmentId = EnvironmentId.make("environment-1");
const app = { projectId: ProjectId.make("project-1"), appId: "ledger" };

const report = (message: string): AppErrorReport => ({
  kind: "exception",
  message,
  at: "2026-01-01T10:00:00.000Z",
});

async function renderWithErrors(errors: AppErrorReport[]) {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  errorsAtom.current = Atom.make(AsyncResult.success({ errors, recentCalls: [] }));
  return render(
    <AppProblemIndicator app={app} environmentId={environmentId} reloadKey="key" placement="tab" />,
  );
}

it("shows no mark while the App has no errors", async () => {
  await using screen = await renderWithErrors([]);
  expect(screen.container.querySelectorAll("button")).toHaveLength(0);
});

it("opens a popover that lists the App's errors", async () => {
  await using screen = await renderWithErrors([
    report("entries is not defined"),
    report("insert failed"),
  ]);

  const mark = screen.container.querySelector("button");
  expect(mark).not.toBeNull();
  await userEvent.click(mark!);

  const dialog = document.querySelector('[data-slot="popover-popup"]');
  expect(dialog).not.toBeNull();
  expect(dialog!.textContent).toContain("entries is not defined");
});
