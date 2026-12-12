/**
 * [INPUT]: The Apps directory without any published project apps.
 * [OUTPUT]: Checks keyboard navigation and pointer targets on the Space cover.
 * [POS]: Browser coverage for the Apps directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { AppDirectory } from "./AppDirectory";

vi.mock(import("~/connection/catalog"), async (original) => {
  const { environmentCatalog } = await original();
  const { Atom } = await import("effect/reactivity");
  return {
    environmentCatalog: {
      ...environmentCatalog,
      catalogValueAtom: Atom.make({ isReady: true, entries: new Map() }),
    },
  };
});

it("tabs from Space to Pull Requests without a second stop on the Space card", async () => {
  await using screen = await render(<AppDirectory />, { router: "/apps" });

  await userEvent.tab();
  await expect.element(screen.getByRole("link", { name: /^Space\b/ })).toHaveFocus();
  await userEvent.tab();
  await expect.element(screen.getByRole("link", { name: /^Pull Requests\b/ })).toHaveFocus();
});

it("routes clicks on the Space preview and action to the same listing", async () => {
  await using screen = await render(<AppDirectory />, { router: "/apps" });
  const workspace = screen.getByRole("region", { name: "Workspace" });
  const link = workspace.getByRole("link", { name: /^Space\b/ }).element();

  for (const label of ["Example data", "View details"]) {
    const { x, y, width, height } = workspace.getByText(label).element().getBoundingClientRect();
    const target = document.elementFromPoint(x + width / 2, y + height / 2);
    expect(target?.closest("a")).toBe(link);
  }
});
