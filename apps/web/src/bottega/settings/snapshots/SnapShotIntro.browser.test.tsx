/**
 * [INPUT]: The SnapShots settings route with a local desktop capture fixture.
 * [OUTPUT]: Browser coverage for playback, reduced motion and the boundary with real setup.
 * [POS]: Integration tests for the SnapShots example.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopSnapShotState } from "@t3tools/contracts/ipc";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { flushSync } from "react-dom";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render, stubGlobal } from "../../../../test/render";
import "~/index.css";
import { SnapShotSettings } from "~/components/settings/SnapShotSettings";
import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
} from "~/hooks/useSettings";

function setup(enabled: boolean, animations: boolean) {
  const cleanup = new DisposableStack();
  cleanup.use(
    stubGlobal("desktopBridge", {
      getSnapShotState: async (): Promise<DesktopSnapShotState> => ({
        mode: "direct",
        shortcut: { kind: "both-shift-keys" },
        shortcutRegistered: true,
        shortcutMessage: null,
        message: null,
        macPermissions: { screenRecording: true, accessibility: true },
      }),
      onSnapShotEvent: () => () => {},
      setSnapShotShortcutSuppressed: async () => {},
    }),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    snapShotEnabled: enabled,
    snapShotAnimations: animations,
  });
  cleanup.defer(__resetClientSettingsPersistenceForTests);
  return cleanup;
}

it("seeks all layers together and pauses the example while setting up capture", async () => {
  using _settings = setup(false, true);
  await using screen = await render(<SnapShotSettings />, { router: "/settings/snap-shot" });
  const button = (name: string) => screen.getByRole("button", { name });
  const enable = screen.getByRole("switch", { name: "Enable snapshots" });
  await expect.element(enable).toBeEnabled();
  const animations = () =>
    screen.container
      .getAnimations({ subtree: true })
      .filter((item) => item instanceof CSSAnimation);
  const expectPlayback = async (state: "paused" | "running") =>
    vi.waitFor(() => {
      const layers = animations();
      expect(layers.length).toBeGreaterThan(1);
      expect(layers.every((item) => item.playState === state)).toBe(true);
    });
  await button("Replay").click();
  await expectPlayback("running");
  await button("Add to draft").click();
  await expect.element(button("Add to draft")).toHaveAttribute("aria-current", "step");
  await screen.getByTitle("Pause").click();
  await expectPlayback("paused");
  await button("First frame").click();
  await expect.element(button("Press both Shift keys")).toHaveAttribute("aria-current", "step");
  await vi.waitFor(() => expect(animations().every((item) => item.currentTime === 0)).toBe(true));
  await expect.element(enable).not.toBeChecked();
  await screen.getByTitle("Play").click();
  await expectPlayback("running");
  await enable.click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await expectPlayback("paused");
  await page.getByRole("button", { name: "Finish later" }).click();
  await expectPlayback("running");
  await expect.element(enable).not.toBeChecked();
});

it("lets users who turned animations off inspect each chapter without starting playback", async () => {
  using _settings = setup(true, false);
  await using screen = await render(<SnapShotSettings />, {
    router: "/settings/snap-shot",
    locale: "zh",
  });
  const button = (name: string) => screen.getByRole("button", { name });
  await button("查看演示").click();
  await button("添加到草稿").click();
  await expect.element(button("添加到草稿")).toHaveAttribute("aria-current", "step");
  // Chromium can report the start of a skipped chapter after the start of the chosen one.
  const skippedMeter = button("截取当前窗口").element().querySelector("span > span")!;
  flushSync(() =>
    skippedMeter.dispatchEvent(
      new AnimationEvent("animationstart", { bubbles: true, elapsedTime: 0 }),
    ),
  );
  await expect.element(button("添加到草稿")).toHaveAttribute("aria-current", "step");
  await expect.element(screen.getByTitle("播放")).toBeVisible();
  await button("截取当前窗口").click();
  await expect.element(button("截取当前窗口")).toHaveAttribute("aria-current", "step");
  await expect.element(screen.getByTitle("播放")).toBeVisible();
  await button("收起演示").click();
  await expect.element(button("截取当前窗口")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("switch").first()).toBeChecked();
});
