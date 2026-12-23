/**
 * [INPUT]: What the always-mounted piece knows: this computer's paused reading, the relay sign-in, whether the app has a primary computer, whether the window is an app or pop-out window, the moment, and what the last reading evaluated to.
 * [OUTPUT]: resolvePausedHostCheck: whether the link state is read again and whether this computer's server is told to check its plan now.
 * [POS]: Pure decision of PausedHostPlanCheck.tsx. The piece asks when the pause arrives (its mount, or the first reading that says so) and each time the window comes back while the computer is paused — never for a re-render of the same reading, and never without a sign-in, without a computer, or in an app window. A window return also reads the link state again, because a computer that has been open for weeks can hold a reading from before its server paused itself; the refreshed reading then asks through the reading path.
 * [PROTOCOL]: Update this header when making changes.
 */

export function resolvePausedHostCheck(input: {
  /** "reading": the link state was evaluated. "return": the window came back to the foreground. */
  readonly event: "reading" | "return";
  /** What the last reading of the link state says: the computer's own server paused it. */
  readonly paused: boolean;
  /** A relay session is signed in. */
  readonly signedIn: boolean;
  /** The app has a computer of its own. */
  readonly hasPrimaryComputer: boolean;
  /** An app or pop-out window: the main window asks. */
  readonly appWindow: boolean;
  /** The gate's outcome at the last reading; null before the first one. */
  readonly before: boolean | null;
}): { readonly ask: boolean; readonly refresh: boolean } {
  const none = { ask: false, refresh: false };
  if (!input.signedIn || !input.hasPrimaryComputer || input.appWindow) return none;
  if (input.event === "return") {
    // Read the state again on every return: the cached reading can be weeks old. Ask at once
    // only when the last reading already said paused; a refreshed reading that newly says so
    // asks through the reading path.
    return { ask: input.paused, refresh: true };
  }
  // A reading asks once when the pause arrives: the mount, or the first reading that says so.
  return { ask: input.paused && input.before !== true, refresh: false };
}
