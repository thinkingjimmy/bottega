/**
 * [INPUT]: A checkout mismatch rendered inside the composer notice strip.
 * [OUTPUT]: Browser coverage for branch names and the restore, inspect, and stay actions.
 * [POS]: Interaction tests for the branch mismatch notice.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { branchMismatchBannerItem } from "~/components/chat/ThreadActivityBanners";
import { render } from "../../../test/render";
import { ComposerNoticeStrips } from "./ComposerNoticeStrips";

const currentBranch = "feature/editor/multi-file-drafts/keep-selection";
const previousBranch = "feature/payments/" + "checkout".repeat(10) + "/refund-timeout";

function notice({
  restoreDisabled = false,
  restoring = false,
  onRestore = vi.fn(),
  onStay = vi.fn(),
} = {}) {
  return (
    <div style={{ width: "min(360px, 100%)" }}>
      <ComposerNoticeStrips
        items={[
          branchMismatchBannerItem({
            mismatchKey: "checkout",
            mismatch: { currentBranch, threadBranch: previousBranch },
            restoreDisabled,
            restoring,
            onRestore,
            onStay,
          }),
        ]}
      />
    </div>
  );
}

it("keeps both actions beside the current branch and reveals the full previous branch on hover", async () => {
  const onRestore = vi.fn();
  const onStay = vi.fn();
  await using screen = await render(notice({ onRestore, onStay }));
  const current = screen.getByTitle(currentBranch);
  const restore = screen.getByRole("button", { name: "Switch back", exact: true });
  const stay = screen.getByRole("button", { name: "Stay on this branch" });
  const info = screen.getByRole("button", { name: "Show previous branch" });
  expect(current.query()).not.toBeNull();
  const currentRect = current.element().getBoundingClientRect();
  const stayRect = stay.element().getBoundingClientRect();
  expect(currentRect.width).toBeGreaterThan(0);
  expect(currentRect.right).toBeLessThanOrEqual(restore.element().getBoundingClientRect().left);
  expect(currentRect.top).toBeLessThan(stayRect.bottom);
  expect(currentRect.bottom).toBeGreaterThan(stayRect.top);

  const previous = page.getByText(previousBranch, { exact: true });
  await expect.element(previous).not.toBeInTheDocument();
  await userEvent.hover(info);
  await expect.element(previous).toBeVisible();
  expect(previous.element().scrollWidth).toBeLessThanOrEqual(previous.element().clientWidth);
  await userEvent.keyboard("{Escape}");
  await expect.element(previous).not.toBeInTheDocument();
  await info.click();
  await expect.element(previous).toBeVisible();
  expect(onRestore).not.toHaveBeenCalled();
  expect(onStay).not.toHaveBeenCalled();
  await stay.click();
  expect(onStay).toHaveBeenCalledOnce();
  expect(onRestore).not.toHaveBeenCalled();
});

it("lets the keyboard inspect before switching, and keeps stay available on a read-only checkout", async () => {
  const onRestore = vi.fn();
  await using screen = await render(notice({ onRestore }));
  const restore = screen.getByRole("button", { name: "Switch back", exact: true });
  const stay = screen.getByRole("button", { name: "Stay on this branch" });
  const info = screen.getByRole("button", { name: "Show previous branch" });
  const previous = page.getByText(previousBranch, { exact: true });

  await userEvent.tab();
  await expect.element(restore).toHaveFocus();
  await expect.element(previous).toBeVisible();
  await userEvent.tab();
  await expect.element(info).toHaveFocus();
  await expect.element(previous).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(previous).not.toBeInTheDocument();
  expect(onRestore).not.toHaveBeenCalled();
  await restore.click();
  expect(onRestore).toHaveBeenCalledOnce();

  await screen.rerender(notice({ restoreDisabled: true }));
  await expect.element(restore).toBeDisabled();
  await expect.element(stay).toBeEnabled();
  await screen.rerender(notice({ restoreDisabled: true, restoring: true }));
  await expect.element(screen.getByRole("button", { name: "Restoring..." })).toBeDisabled();
  await expect.element(stay).toBeDisabled();
});

it("shows the whole previous branch on the first tap in a narrow Chinese composer", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const device = cdp();
  await using _phone = {
    async [Symbol.asyncDispose]() {
      await device.send("Emulation.setTouchEmulationEnabled", { enabled: false });
      await page.viewport(viewport.width, viewport.height);
    },
  };
  await page.viewport(320, 640);
  await device.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const onRestore = vi.fn();
  const onStay = vi.fn();
  await using screen = await render(notice({ onRestore, onStay }), { locale: "zh" });
  const info = screen.getByRole("button", { name: "查看原分支名称" });
  const name = screen.getByTitle(currentBranch);
  const restore = screen.getByRole("button", { name: "切回原分支" });
  const stay = screen.getByRole("button", { name: "留在当前分支" });
  await expect.element(screen.getByText("当前分支")).toBeVisible();
  expect(name.element().clientWidth).toBeGreaterThan(24);
  expect(restore.element().getBoundingClientRect().top).toBe(
    stay.element().getBoundingClientRect().top,
  );
  expect(stay.element().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);

  const rect = info.element().getBoundingClientRect();
  expect(rect.width).toBeGreaterThanOrEqual(44);
  // CDP takes coordinates in the main viewport; Vitest renders the notice in a frame.
  const frame = window.frameElement?.getBoundingClientRect();
  const touch = {
    x: (frame?.left ?? 0) + rect.x + rect.width / 2,
    y: (frame?.top ?? 0) + rect.y + rect.height / 2,
  };
  const tapInfo = async () => {
    await device.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch] });
    await device.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const previous = page.getByText(previousBranch, { exact: true });
  await tapInfo();
  await expect.element(previous).toBeVisible();
  const code = previous.element();
  expect(code.scrollWidth).toBeLessThanOrEqual(code.clientWidth);
  expect(code.clientHeight).toBeGreaterThan(parseFloat(getComputedStyle(code).lineHeight));
  await tapInfo();
  await expect.element(previous).not.toBeInTheDocument();
  expect(onRestore).not.toHaveBeenCalled();
  expect(onStay).not.toHaveBeenCalled();
});
