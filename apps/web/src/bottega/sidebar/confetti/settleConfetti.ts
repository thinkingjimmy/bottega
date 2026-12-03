/**
 * [INPUT]: Client preferences, the system motion preference, and canvas-confetti.
 * [OUTPUT]: Provides playSettleConfetti for the sidebar's successful settle action.
 * [POS]: Owns the celebration canvas and its lifetime across thread navigation.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  getClientSettings,
  isClientSettingsHydrated,
  subscribeClientSettings,
} from "../../../hooks/useSettings";

const CORNER_BURST = {
  particleCount: 50,
  spread: 50,
  startVelocity: 55,
  gravity: 1,
  decay: 0.92,
  ticks: 110,
  scalar: 0.9,
  colors: ["#f97316", "#facc15", "#38bdf8", "#a78bfa", "#34d399", "#fb7185"],
};

let playing = false;

export async function playSettleConfetti() {
  if (playing) return;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const canPlay = () =>
    isClientSettingsHydrated() &&
    getClientSettings().sidebarSettleConfettiEnabled &&
    !reducedMotion.matches &&
    document.visibilityState === "visible" &&
    document.hasFocus();
  if (!canPlay()) return;

  playing = true;
  try {
    const { default: confetti } = await import("canvas-confetti");
    if (!canPlay()) return;

    const canvas = document.createElement("canvas");
    if (!canvas.getContext("2d")) return;
    canvas.dataset.settleConfetti = "";
    canvas.setAttribute("aria-hidden", "true");
    canvas.className = "pointer-events-none fixed inset-0 z-40 size-full";

    const fire = confetti.create(canvas, { resize: true, disableForReducedMotion: true });
    const stop = () => fire.reset();
    const stopIfInactive = () => {
      if (!canPlay()) stop();
    };
    const unsubscribe = subscribeClientSettings(stopIfInactive);
    const deadline = window.setTimeout(stop, 2_500);
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", stopIfInactive);
    reducedMotion.addEventListener("change", stopIfInactive);
    try {
      document.body.append(canvas);
      await Promise.all([
        fire({ ...CORNER_BURST, origin: { x: 0, y: 1 }, angle: 45 }),
        fire({ ...CORNER_BURST, origin: { x: 1, y: 1 }, angle: 135 }),
      ]);
    } finally {
      window.clearTimeout(deadline);
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", stopIfInactive);
      reducedMotion.removeEventListener("change", stopIfInactive);
      unsubscribe();
      canvas.remove();
      stop();
    }
  } catch {
    // Drawing is optional and must not interrupt the settle action.
  } finally {
    playing = false;
  }
}
