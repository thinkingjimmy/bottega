/**
 * [INPUT]: The Apps directory without any published project apps.
 * [OUTPUT]: Checks keyboard navigation between built-in app listings.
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
