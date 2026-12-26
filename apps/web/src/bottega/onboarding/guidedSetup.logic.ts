/**
 * [INPUT]: Live ProviderInstallState, ProviderAuthState, and ServerProvider metadata from contracts.
 * [OUTPUT]: Pure guided-setup state machine helpers (isInstallRunning, isAuthRunning, ownInstallState, resolveGuidedPhase, resolveSignInView, signInHost, isDeviceCodeDisabledMessage).
 * [POS]: Shared logic layer behind GuidedAgentSetup (used in both dialog and inline surfaces) so every setup state transition is tested without rendering.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type {
  ProviderAuthInteraction,
  ProviderAuthState,
  ProviderInstallState,
} from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";

const INSTALL_RUNNING = new Set<ProviderInstallState["phase"]>([
  "downloading",
  "extracting",
  "verifying",
]);

const AUTH_RUNNING = new Set<ProviderAuthState["phase"]>(["starting", "waiting", "verifying"]);

// Matches both CodexCliAuth's normalized detail and raw CLI errors when ChatGPT declines device-code login.
const DEVICE_CODE_DISABLED_PATTERN =
  /refused device code sign-in|device code login is not enabled|device code request failed with status 40[34]/i;

export const isInstallRunning = (state: ProviderInstallState | null | undefined): boolean =>
  state != null && INSTALL_RUNNING.has(state.phase);

export const isAuthRunning = (state: ProviderAuthState | null | undefined): boolean =>
  state != null && AUTH_RUNNING.has(state.phase);

/**
 * The install state this setup flow owns. Every instance of a driver shares one install stream,
 * and right after starting a new operation the stream can still emit the previous operation.
 */
export function ownInstallState(
  started: ProviderInstallState | null,
  current: ProviderInstallState | null,
): ProviderInstallState | null {
  if (started === null) return current;
  return current?.operationId === started.operationId ? current : started;
}

/** The host name a sign-in page lives on, such as `claude.ai` or `auth.openai.com`. */
export function signInHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Whether a Codex auth error indicates ChatGPT has device code sign-in turned off (403/404). */
export function isDeviceCodeDisabledMessage(message: string | null | undefined): boolean {
  return typeof message === "string" && DEVICE_CODE_DISABLED_PATTERN.test(message);
}

export type GuidedPhase = "installReady" | "installing" | "installError" | "signIn" | "verifying";

/**
 * Top-level phase for the unified guided setup flow:
 * installReady -> installing -> signIn -> verifying (with installError on failure).
 */
export function resolveGuidedPhase(input: {
  readonly provider: Pick<ServerProvider, "installed">;
  readonly install: ProviderInstallState | null;
  readonly installError: string | null;
  readonly auth: ProviderAuthState | null;
  readonly awaitingPostInstallRefresh?: boolean;
  readonly awaitingPostAuthRefresh?: boolean;
}): GuidedPhase {
  if (isInstallRunning(input.install)) return "installing";
  if (!input.provider.installed) {
    if (input.awaitingPostInstallRefresh && input.install?.phase === "succeeded") {
      return "installing";
    }
    if (input.installError !== null || input.install?.phase === "failed") {
      return "installError";
    }
    return "installReady";
  }
  if (
    input.auth?.phase === "verifying" ||
    (input.awaitingPostAuthRefresh && input.auth?.phase === "succeeded")
  ) {
    return "verifying";
  }
  return "signIn";
}

type CredentialsFields = Extract<ProviderAuthInteraction, { type: "credentials" }>["fields"];
type TerminalInteraction = Extract<ProviderAuthInteraction, { type: "terminal" }>;

export type GuidedSignInView =
  | { readonly kind: "localReady"; readonly error: string | null }
  | { readonly kind: "starting"; readonly message: string | null }
  | {
      readonly kind: "localWaiting";
      readonly url: string;
      readonly host: string | null;
      readonly requiresConsent: boolean;
      /** Only true when the server expects a pasted localhost callback URL (e.g. Antigravity). */
      readonly acceptsCallbackUrl: boolean;
    }
  | {
      readonly kind: "pasteCode";
      readonly url: string;
      readonly host: string | null;
      readonly secret: boolean;
      readonly via:
        | { readonly type: "complete" }
        | {
            readonly type: "respond";
            readonly interactionId: string;
            readonly fieldName: string;
            readonly fieldLabel: string;
          };
    }
  | {
      readonly kind: "deviceCode";
      readonly url: string;
      readonly host: string | null;
      readonly userCode: string;
    }
  | {
      readonly kind: "deviceBlocked";
      readonly message: string;
    }
  | {
      readonly kind: "credentials";
      readonly interactionId: string;
      readonly fields: CredentialsFields;
    }
  | {
      readonly kind: "plaintextStorage";
    }
  | {
      readonly kind: "terminalInteraction";
      readonly interaction: TerminalInteraction;
    };

/**
 * Resolves the exact sign-in sub-view for an installed provider based on live auth state.
 * Distinguishes local browser waiting, Claude/Antigravity 2-step paste-code, Codex 2-step
 * device-code, Codex 403 recovery, API key / credentials forms, and ACP terminal auth.
 */
export function resolveSignInView(input: {
  readonly driver: ProviderDriverKind;
  readonly auth: ProviderAuthState | null;
}): GuidedSignInView {
  const { driver, auth } = input;
  if (auth === null || !isAuthRunning(auth)) {
    if (
      auth?.phase === "failed" &&
      driver === "codex" &&
      isDeviceCodeDisabledMessage(auth.message)
    ) {
      return { kind: "deviceBlocked", message: auth.message! };
    }
    return {
      kind: "localReady",
      error: auth?.phase === "failed" ? auth.message : null,
    };
  }

  const interaction = auth.interaction;
  if (interaction?.type === "deviceCode") {
    return {
      kind: "deviceCode",
      url: interaction.url,
      host: signInHost(interaction.url),
      userCode: interaction.userCode,
    };
  }
  if (interaction?.type === "credentials") {
    if (auth.authorizationUrl !== null && interaction.fields.length === 1) {
      const field = interaction.fields[0]!;
      return {
        kind: "pasteCode",
        url: auth.authorizationUrl,
        host: signInHost(auth.authorizationUrl),
        secret: field.secret,
        via: {
          type: "respond",
          interactionId: interaction.id,
          fieldName: field.name,
          fieldLabel: field.label,
        },
      };
    }
    return {
      kind: "credentials",
      interactionId: interaction.id,
      fields: interaction.fields,
    };
  }
  if (interaction?.type === "browser") {
    if (driver === "claudeAgent" && interaction.acceptsCallback === true) {
      return {
        kind: "pasteCode",
        url: interaction.url,
        host: signInHost(interaction.url),
        secret: true,
        via: { type: "complete" },
      };
    }
    return {
      kind: "localWaiting",
      url: interaction.url,
      host: signInHost(interaction.url),
      requiresConsent: interaction.requiresConsent,
      acceptsCallbackUrl: interaction.acceptsCallback === true,
    };
  }
  if (interaction?.type === "plaintextStorage") {
    return { kind: "plaintextStorage" };
  }
  if (interaction?.type === "terminal") {
    return { kind: "terminalInteraction", interaction };
  }
  if (auth.authorizationUrl) {
    return {
      kind: "localWaiting",
      url: auth.authorizationUrl,
      host: signInHost(auth.authorizationUrl),
      requiresConsent: false,
      acceptsCallbackUrl: driver === "antigravity",
    };
  }
  return { kind: "starting", message: auth.message };
}
