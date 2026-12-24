/**
 * [INPUT]: The live snooze menu, root dialog host, timeline notice and user actions.
 * [OUTPUT]: Browser coverage of selection, cancellation, mailing and receipt.
 * [POS]: Web snooze letter integration tests.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, fakeTimers, render } from "../../../test/render";
import { CustomSnoozeDialogHost } from "~/components/LazyRootDialogs";
import { resolveSnoozePresets } from "~/components/Sidebar.snooze";
import type { SnoozeChoice } from "~/components/customSnoozeDialogStore";
import { Menu, MenuTrigger, MenuPopup } from "~/components/ui/menu";
import appCss from "~/index.css?inline";
import { SnoozeMenuItems } from "./SnoozeMenuItems";
import { SnoozeLetterNotice } from "./SnoozeLetterNotice";

function Picker({ onSnooze }: { onSnooze: (choice: SnoozeChoice) => void }) {
  const environmentId = EnvironmentId.make("local");
  const presets = resolveSnoozePresets(new Date("2099-04-11T12:00:00Z"), "24-hour", environmentId);
  return (
    <>
      <style>{appCss}</style>
      <Menu>
        <MenuTrigger>Snooze</MenuTrigger>
        <MenuPopup>
          <SnoozeMenuItems
            presets={presets}
            timestampFormat="24-hour"
            environmentId={environmentId}
            onSnooze={onSnooze}
          />
        </MenuPopup>
      </Menu>
      <CustomSnoozeDialogHost />
    </>
  );
}

it("opens a letter only from the envelope and drops the draft on close or Escape", async () => {
  const onSnooze = vi.fn();
  await using screen = await render(<Picker onSnooze={onSnooze} />);
  const trigger = screen.getByRole("button", { name: "Snooze" });
  const envelope = page.getByRole("menuitem", { name: /Write a letter · / }).first();
  const input = page.getByRole("textbox");
  const send = page.getByRole("button", { name: "Send" });
  await trigger.click();
  await envelope.click();
  await expect.element(input).toHaveFocus();
  await input.fill("  ");
  await expect.element(send).toBeDisabled();
  await input.fill("cancel me");
  const close = page.getByRole("button", { name: "Close" });
  const rect = close.element().getBoundingClientRect();
  const form = input.element().closest("form")!.getBoundingClientRect();
  expect(rect.bottom).toBeLessThan(form.top);
  expect(rect.right).toBeLessThanOrEqual(window.innerWidth);
  await close.click();
  await trigger.click();
  await envelope.click();
  await expect.element(input).toHaveValue("");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(onSnooze).not.toHaveBeenCalled();
  await trigger.click();
  await page.getByRole("menuitem", { name: /^Indefinitely/ }).click();
  expect(onSnooze).toHaveBeenCalledOnce();
  expect(onSnooze.mock.calls[0]?.[0]).toMatchObject({ snoozedUntil: INDEFINITE_SNOOZE_UNTIL });
  expect(onSnooze.mock.calls[0]?.[0]).not.toHaveProperty("snoozeNote");
});

it("keeps custom time selection pending until the letter is mailed", async () => {
  const onSnooze = vi.fn();
  await using screen = await render(<Picker onSnooze={onSnooze} />);
  await screen.getByRole("button", { name: "Snooze" }).click();
  await page.getByRole("menuitem", { name: /Write a letter · Custom/ }).click();
  await page.getByRole("button", { name: "Write a letter" }).click();
  const input = page.getByRole("textbox");
  await input.fill("   Test on mobile\nwith one hand.  ");
  expect(onSnooze).not.toHaveBeenCalled();
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await vi.waitFor(() => expect(onSnooze).toHaveBeenCalledOnce());
  expect(onSnooze).toHaveBeenCalledWith({
    snoozedUntil: expect.any(String),
    snoozeNote: "Test on mobile\nwith one hand.",
  });
});

it("expands long letters, shows both dates, and supports undoing receipt", async () => {
  const acknowledge = vi.fn(async () => true).mockResolvedValueOnce(false);
  const text = "One\nTwo\nThree\nFour\nFive\n<script>plain text</script>";
  await using screen = await render(
    <>
      <style>{appCss}</style>
      <SnoozeLetterNotice
        letter={{ text, sentAt: "2026-12-22T15:41:00.000Z" }}
        wokeAt="2026-12-23T15:41:00.000Z"
        onAcknowledge={acknowledge}
      />
    </>,
  );
  await expect.element(screen.getByRole("heading")).toHaveTextContent("From you yesterday");
  await screen.getByRole("button", { name: "Show more" }).click();
  expect(screen.getByRole("article").element().querySelector("p")?.textContent).toBe(text);
  expect(screen.getByRole("article").element().querySelector("script")).toBeNull();
  await screen.getByRole("button", { name: "View mailing and delivery times" }).click();
  await expect.element(page.getByText("Delivered", { exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await screen.getByRole("button", { name: "Got it" }).click();
  await screen.getByRole("button", { name: "Undo" }).click();
  await expect.element(screen.getByRole("article")).toBeVisible();
  expect(acknowledge).not.toHaveBeenCalled();
  {
    using _timers = fakeTimers();
    await screen.getByRole("button", { name: "Got it" }).click();
    await expect.element(screen.getByRole("button", { name: "Undo" })).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(acknowledge).toHaveBeenCalledOnce();
    await expect.element(screen.getByRole("article")).toBeVisible();
  }
  await screen.getByRole("button", { name: "Got it" }).click();
  // Navigation can unmount the receipt while its tear animation is still running.
  await screen.unmount();
  expect(acknowledge).toHaveBeenCalledTimes(2);
});

it("mails one preset letter with the close control outside the paper on desktop", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(930, 564);
  try {
    const onSnooze = vi.fn();
    await using screen = await render(<Picker onSnooze={onSnooze} />);
    await screen.getByRole("button", { name: "Snooze" }).click();
    await page.getByRole("menuitem", { name: /Write a letter · Indefinitely/ }).click();
    const input = page.getByRole("textbox");
    await input.fill("Check the drop target on a small phone.");
    const paper = input.element().closest("form")!.getBoundingClientRect();
    const close = page.getByRole("button", { name: "Close" }).element().getBoundingClientRect();
    expect(close.right - close.width / 2).toBeGreaterThan(paper.right);
    expect(close.bottom).toBeLessThan(paper.top);
    await page.getByRole("button", { name: "Send" }).click();
    await vi.waitFor(() => expect(onSnooze).toHaveBeenCalledOnce());
    expect(onSnooze).toHaveBeenCalledWith({
      snoozedUntil: INDEFINITE_SNOOZE_UNTIL,
      snoozeNote: "Check the drop target on a small phone.",
    });
  } finally {
    await page.viewport(viewport.width, viewport.height);
  }
});

it("stamps an expanded note in place on a narrow screen and lets the reader fold it", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const letter = {
      text: "First\nSecond\nThird\nFourth",
      sentAt: "2026-12-22T15:41:00.000Z",
      wokeAt: "2026-12-23T15:41:00.000Z",
      receivedAt: "2026-12-23T16:05:00.000Z",
    };
    const show = (signed: boolean) => (
      <>
        <style>{appCss}</style>
        <SnoozeLetterNotice
          letter={letter}
          wokeAt={letter.wokeAt}
          {...(signed
            ? { receivedAt: letter.receivedAt, openOnReceipt: true }
            : { onAcknowledge: async () => true })}
        />
      </>
    );
    await using screen = await render(show(false), { locale: "zh" });
    const article = screen.getByRole("article");
    const more = screen.getByRole("button", { name: "展开全文" });
    await expect.element(more).toBeVisible();
    // A narrow pane can live inside a wide window. Only the available paper width matters.
    screen.container.style.width = "330px";
    await page.viewport(1000, 844);
    await expect.element(more).toBeVisible();
    await more.click();
    const height = article.element().clientHeight;
    await screen.rerender(show(true));
    const stamp = screen.getByRole("button", { name: "收起留言" });
    await expect.element(stamp).toHaveAttribute("aria-description", "已签收");
    expect(stamp.element().querySelector("svg")?.textContent).toContain("已签收");
    expect(article.element().clientHeight).toBe(height);
    expect(article.element().scrollWidth).toBeLessThanOrEqual(screen.container.clientWidth);
    expect(article.element().querySelector("p")?.dataset.expanded).toBe("true");
    await screen.getByRole("button", { name: "查看寄出和送达时间" }).click();
    await expect.element(page.getByRole("dialog").getByText("签收")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    screen.container.style.width = "720px";
    await expect.element(screen.getByRole("button", { name: "收起正文" })).not.toBeInTheDocument();
    screen.container.style.width = "320px";
    await expect.element(screen.getByRole("button", { name: "收起正文" })).toBeVisible();
    await stamp.click();
    const folded = screen.getByRole("button", { name: "展开留言" });
    expect(folded.element().textContent).toContain("First");
    await folded.click();
    await expect.element(stamp).toBeVisible();
    expect(article.element().hasAttribute("data-stamping")).toBe(false);
  } finally {
    await page.viewport(viewport.width, viewport.height);
  }
});

it("keeps a manually folded letter closed when a reply wins the undo race", async () => {
  const onAcknowledge = vi.fn(async () => true);
  const letter = {
    text: "Check the inbox",
    sentAt: "2026-12-22T15:41:00.000Z",
    wokeAt: "2026-12-23T15:41:00.000Z",
    receivedAt: "2026-12-23T16:05:00.000Z",
  };
  await using screen = await render(
    <SnoozeLetterNotice letter={letter} wokeAt={letter.wokeAt} onAcknowledge={onAcknowledge} />,
  );
  screen.container.style.width = "320px";
  const details = screen.getByRole("button", { name: "View mailing and delivery times" });
  await vi.waitFor(() => expect(details.element().textContent).toContain("Delivered"));
  await screen.getByRole("button", { name: "Got it" }).click();
  await screen.getByRole("button", { name: "Undo" }).click();
  await expect.element(details).toBeVisible();
  await screen.getByRole("button", { name: "Got it" }).click();
  await expect.element(screen.getByRole("button", { name: "Undo" })).toBeVisible();
  await screen.rerender(
    <SnoozeLetterNotice
      letter={letter}
      wokeAt={letter.wokeAt}
      receivedAt={letter.receivedAt}
      openOnReceipt
    />,
  );
  await expect.element(screen.getByRole("button", { name: "Expand note" })).toBeVisible();
  await screen.unmount();
  expect(onAcknowledge).not.toHaveBeenCalled();
});
