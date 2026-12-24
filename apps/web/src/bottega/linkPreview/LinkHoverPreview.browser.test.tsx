/**
 * [INPUT]: A rendered website hover link with the environment HTTP layer mocked.
 * [OUTPUT]: Checks no preview request fires before the first hover, and one fires on it.
 * [POS]: Privacy regression test for the chat link preview.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import "~/index.css";
import { render } from "../../../test/render";
import { SharedTooltipProvider } from "../../components/ui/shared-tooltip";
import { WebsiteHoverLink } from "./LinkHoverPreview";

const state = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("@t3tools/client-runtime/state/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@t3tools/client-runtime/state/runtime")>();
  return {
    ...actual,
    createEnvironmentQueryAtomFamily: () => (key: { input: { url: string } }) => {
      state.calls.push(key.input.url);
      return Atom.make(
        AsyncResult.success({
          kind: "website" as const,
          title: "Bottega workspace overview",
          description: "Use your agents in one workspace.",
        }),
      );
    },
  };
});
vi.mock("~/state/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/state/session")>()),
  useEnvironmentScope: () => true,
}));

it("makes no preview request before the first hover, and previews after it", async () => {
  const environmentId = EnvironmentId.make("test-env");
  await using screen = await render(
    <SharedTooltipProvider>
      <WebsiteHoverLink
        href="https://example.org/overview"
        environmentId={environmentId}
        link={<a href="https://example.org/overview">workspace overview</a>}
      />
    </SharedTooltipProvider>,
  );
  const link = screen.getByRole("link", { name: "workspace overview" });
  // render() resolves after mount and effects settle: an eagerly rendered preview
  // would already have requested here.
  expect(state.calls).toEqual([]);

  await userEvent.hover(link);
  await vi.waitFor(() => expect(state.calls).toEqual(["https://example.org/overview"]));
  await vi.waitFor(() =>
    expect(document.querySelector('[data-slot="tooltip-popup"]')?.textContent).toContain(
      "Bottega workspace overview",
    ),
  );
});
