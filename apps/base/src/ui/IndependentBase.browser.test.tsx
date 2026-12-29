/**
 * [INPUT]: A paginated table, an editable personal view and host refresh events.
 * [OUTPUT]: Checks continuity during revalidation and removal of invalidated data.
 * [POS]: Browser regression coverage for the shared Base sandbox.
 * [PROTOCOL]: Update this header when making changes.
 */
import "../base.css";
import type { BaseFrameInit, BasePage, BasePageCursor } from "@t3tools/contracts/bottega";
import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../../web/test/render";
import type { BaseDataSource } from "../data/BaseDataSource";
import { BaseLocaleProvider, initBaseLocale } from "./i18n/translate";
import { IndependentBase } from "./IndependentBase";

const init: BaseFrameInit = {
  locale: "en",
  theme: "light",
  timeZone: "UTC",
  views: [],
  table: {
    id: "books",
    name: "Books",
    version: "one",
    events: false,
    editable: false,
    fields: [
      {
        name: "title",
        label: "Title",
        id: "book-title",
        type: "TEXT",
        key: 1,
        writable: false,
        automatic: false,
        required: true,
      },
    ],
  },
};
const second = { version: "one", digest: "books", offset: 60 };
async function openBooks() {
  await initBaseLocale("en");
  let refresh = () => {};
  const requests: (BasePageCursor | undefined)[] = [];
  let failure: string | undefined;
  let revision = 1;
  const data: BaseDataSource = {
    init: async () => init,
    save: vi.fn(),
    ask: vi.fn(),
    remove: vi.fn(),
    subscribe: (fn) => {
      refresh = fn;
      return () => {
        refresh = () => {};
      };
    },
    page: async (_, cursor): Promise<BasePage> => {
      requests.push(cursor);
      if (failure) {
        const cause = failure;
        failure = undefined;
        throw new Error("Page unavailable", { cause });
      }
      const rows = Array.from({ length: 60 }, (_, i) => ({
        title: "Book " + (i + (cursor?.offset ?? 0)),
      }));
      return {
        snapshot: String(revision),
        rows,
        keys: rows.map(({ title }) => ({ key: title, revision })),
        complete: !!cursor,
        ...(cursor ? {} : { cursor: second }),
      };
    },
  };
  return {
    view: (
      <BaseLocaleProvider>
        <IndependentBase init={init} data={data} />
      </BaseLocaleProvider>
    ),
    requests,
    replaceRecords: () => {
      revision++;
      refresh();
    },
    refresh: (code?: string) => {
      failure = code;
      refresh();
    },
  };
}

it("keeps page two, scroll position, checked rows and an unsaved view on refresh and visibility change", async () => {
  const books = await openBooks();
  await using screen = await render(books.view);
  await screen.getByRole("button", { name: "Next page" }).click();
  await expect.element(screen.getByText("Book 60", { exact: true })).toBeInTheDocument();
  const selected = screen.getByRole("checkbox", { name: "Select row 1", exact: true });
  await selected.click();
  await screen.getByRole("button", { name: "Edit view" }).click();
  const draft = screen.getByRole("textbox", { name: "Personal view" });
  await draft.fill("Summer reading");
  const scroll = screen.getByRole("table").element().parentElement!;
  scroll.scrollTop = 120;
  expect(scroll.scrollTop).toBe(120);
  for (const refresh of [
    books.refresh,
    () => document.dispatchEvent(new Event("visibilitychange")),
  ]) {
    const count = books.requests.length;
    await act(() => {
      refresh();
    });
    await vi.waitFor(() => expect(books.requests).toHaveLength(count + 1));
    expect(books.requests.at(-1)).toEqual(second);
    await expect.element(screen.getByText("Page 2")).toBeInTheDocument();
    await expect.element(draft).toHaveValue("Summer reading");
    await expect.element(selected).toBeChecked();
    expect(scroll.isConnected).toBe(true);
    expect(scroll.scrollTop).toBe(120);
  }
});

it("drops a selected record when its key is reused for a new revision", async () => {
  const books = await openBooks();
  await using screen = await render(books.view);
  const row = screen.getByRole("checkbox", { name: "Select row 1", exact: true });
  await row.click();
  await expect.element(row).toBeChecked();
  await act(books.replaceRecords);
  await expect.element(row).not.toBeChecked();
  expect(screen.container.querySelector("footer")!.textContent).not.toContain("selected");
});

it("restarts only an expired cursor and hides results when access is denied", async () => {
  const books = await openBooks();
  await using screen = await render(books.view);
  await screen.getByRole("button", { name: "Next page" }).click();
  await expect.element(screen.getByText("Book 60", { exact: true })).toBeInTheDocument();
  await screen.getByRole("checkbox", { name: "Select row 1", exact: true }).click();
  await act(() => books.refresh("cursor_invalid"));
  await expect.element(screen.getByText("Book 0", { exact: true })).toBeInTheDocument();
  expect(books.requests).toEqual([undefined, second, second, undefined]);
  expect(screen.container.querySelector("footer")!.textContent).not.toContain("selected");
  await screen.getByRole("button", { name: "Next page" }).click();
  await expect.element(screen.getByText("Book 60", { exact: true })).toBeInTheDocument();
  await act(() => books.refresh("denied"));
  await expect.element(screen.getByRole("alert")).toBeInTheDocument();
  expect(books.requests.at(-1)).toEqual(second);
  expect(screen.container.querySelector("table")).toBeNull();
  await expect.element(screen.getByRole("button", { name: "Ask agent" })).toBeDisabled();
});
