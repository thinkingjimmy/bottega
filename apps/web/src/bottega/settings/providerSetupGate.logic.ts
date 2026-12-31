/**
 * [INPUT]: Provider setup gate props (live provider snapshot, binary path, Antigravity auth method, managed Codex and sign-in key flags, enabled/read-only/show-all state) and bottegaFeatures.
 * [OUTPUT]: resolveProviderSetupGate and ProviderSetupGateView selecting between full settings children, inline guided setup, managed Codex setup, or legacy CLI fallback.
 * [POS]: Pure gate-selection logic behind ProviderSetupGate so branch decisions are unit-tested without rendering.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ServerProvider } from "@t3tools/contracts/server";
import type { AntigravityAuthMethod } from "@t3tools/contracts/settings";
import { isHidden } from "@t3tools/shared/bottegaFeatures";

import { providerSetupStep, type ProviderSetupStep } from "./providerSetupStep";

export type ProviderSetupGateView =
  | { readonly kind: "children" }
  | { readonly kind: "guided" }
  | { readonly kind: "managedCodex" }
  | { readonly kind: "cli"; readonly step: ProviderSetupStep };

export interface ResolveProviderSetupGateInput {
  readonly showAll: boolean;
  readonly readOnly: boolean;
  readonly enabled: boolean;
  readonly provider: ServerProvider | undefined;
  readonly binaryPath: string | undefined;
  readonly antigravityAuthMethod: AntigravityAuthMethod;
  readonly managedCodex: boolean;
  readonly hasSignInKey?: boolean | undefined;
}

function antigravityUsesGoogleSignIn(authMethod: AntigravityAuthMethod): boolean {
  return authMethod === "oauth-personal" || authMethod === "oauth-business";
}

function hasCustomCliBinaryPath(
  driver: ServerProvider["driver"],
  binaryPath: string | undefined,
): boolean {
  const trimmed = binaryPath?.trim() ?? "";
  if (!trimmed) return false;
  if (driver === "claudeAgent") return trimmed !== "claude";
  if (driver === "codex") return trimmed !== "codex";
  return false;
}

function shouldGateAntigravity(
  input: ResolveProviderSetupGateInput,
  provider: ServerProvider,
): boolean {
  if (
    !provider.enabled ||
    provider.setup === undefined ||
    !antigravityUsesGoogleSignIn(input.antigravityAuthMethod) ||
    provider.auth.status === "authenticated"
  ) {
    return false;
  }
  const usesCustomBinary = Boolean(input.binaryPath?.trim());
  if (!provider.installed && (usesCustomBinary || !provider.setup.canInstall)) {
    return false;
  }
  if (provider.installed && !provider.setup.canAuthenticate) {
    return false;
  }
  return true;
}

/** Chooses which setup screen, if any, gates a provider's settings editor. */
export function resolveProviderSetupGate(
  input: ResolveProviderSetupGateInput,
): ProviderSetupGateView {
  const { provider } = input;
  if (input.showAll || input.readOnly || !input.enabled || !provider) {
    return { kind: "children" };
  }

  if (provider.driver === "antigravity") {
    return shouldGateAntigravity(input, provider) ? { kind: "guided" } : { kind: "children" };
  }

  const step = providerSetupStep(provider, {
    managedCodex: input.managedCodex,
    hasSignInKey: input.hasSignInKey,
  });
  if (step === null) return { kind: "children" };

  if (input.managedCodex) {
    return isHidden("codex-chatgpt-managed") ? { kind: "children" } : { kind: "managedCodex" };
  }

  // A missing Claude or Codex configured with a custom executable cannot be repaired by the default installer; show the binary-path editor instead.
  if (step === "install" && hasCustomCliBinaryPath(provider.driver, input.binaryPath)) {
    return { kind: "children" };
  }

  const canGuideStep =
    (step === "install" && provider.setup?.canInstall === true) ||
    (step === "signIn" && provider.setup?.canAuthenticate === true);
  if (canGuideStep) {
    return { kind: "guided" };
  }

  // Copilot has no installer or terminal sign-in; keep the full editor reachable for binary path, environment variables, and the disable switch.
  if (provider.driver === "githubCopilot") {
    return { kind: "children" };
  }

  return { kind: "cli", step };
}
