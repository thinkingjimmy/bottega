/**
 * [INPUT]: A provider's live snapshot, how its instance runs (CLI, managed Codex, or sign-in key), and platform info.
 * [OUTPUT]: The one setup step a provider still needs before it can run (install or sign in), or null; and the installer and sign-in commands Bottega can run in a terminal.
 * [POS]: Pure rules behind ProviderSetupGate, so every provider's settings pane decides the same way.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ExecutionEnvironmentPlatformOs } from "@t3tools/contracts/environment";
import type { ServerProvider } from "@t3tools/contracts/server";

import {
  getOnboardingProviderState,
  resolveOnboardingProviderInstallCommand,
} from "../../onboarding/providerReadiness.logic";
import { isBrokenCli } from "../../onboarding/welcomePage.logic";

export type ProviderSetupStep = "install" | "signIn";

/**
 * Only a provider that is plainly not installed or plainly signed out is gated. A failing check,
 * an unknown sign-in and a disabled provider keep the full settings, where their fixes live.
 */
export function providerSetupStep(
  provider: ServerProvider | undefined,
  options: { readonly managedCodex: boolean; readonly hasSignInKey?: boolean | undefined },
): ProviderSetupStep | null {
  if (provider === undefined || !provider.enabled) return null;
  // A sign-in link the agent sent is followed from the status row of the full settings.
  if (provider.auth.action) return null;
  if (options.managedCodex) {
    // Bottega downloads its own Codex as part of the ChatGPT sign-in, so that is the one step.
    return provider.auth.status === "authenticated" ? null : "signIn";
  }
  if (isBrokenCli(provider)) return null;
  const state = getOnboardingProviderState(provider);
  // Providers that accept an API key need the full Account section to enter, replace, or clear it while signed out.
  if (state === "signIn" && options.hasSignInKey) return null;
  return state === "install" || state === "signIn" ? state : null;
}

const TERMINAL_DRIVERS = ["claudeAgent", "codex"] as const;
export type TerminalSetupDriver = (typeof TERMINAL_DRIVERS)[number];

/** Drivers whose official installer and sign-in command Bottega can run in its own terminal. */
export function isTerminalSetupDriver(driver: string): driver is TerminalSetupDriver {
  return (TERMINAL_DRIVERS as ReadonlyArray<string>).includes(driver);
}

export function providerInstallCommand(
  driver: string,
  platform: ExecutionEnvironmentPlatformOs,
): string | null {
  return isTerminalSetupDriver(driver)
    ? resolveOnboardingProviderInstallCommand(driver, platform)
    : null;
}
