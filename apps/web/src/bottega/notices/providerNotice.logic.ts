/**
 * [INPUT]: ServerProvider from @t3tools/contracts; gt-react msg and the MessageResolver from ~/i18n/messages.
 * [OUTPUT]: providerNotice (one banner model per provider state), summarizeProviderDetail, readableVersionRange, hasProviderSetup, incompatibleVersion.
 * [POS]: apps/web/src/bottega/notices' copy rules. ProviderStatusBanner renders providerNotice; WelcomePage's agent rows use summarizeProviderDetail.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ServerProvider } from "@t3tools/contracts";
import { msg } from "gt-react";

import { formatProviderDriverKindLabel } from "../../providerModels";
import { m, type MessageResolver } from "../../i18n/messages";

export type NoticeTone = "error" | "warning" | "info";

/**
 * One banner: a title that says what happened, at most one line of help, and one action.
 * `settings` fixes it in Bottega (provider settings check again when they finish). `recheck`
 * is for a fix the user makes outside Bottega, such as a CLI sign-in in a terminal.
 */
export interface ProviderNotice {
  readonly tone: NoticeTone;
  readonly title: string;
  readonly description: string | null;
  // A command to run in a terminal. The description names it; the banner shows it as a copyable chip.
  readonly command: string | null;
  // The raw text, behind Details, when the description shortens it.
  readonly details: string | null;
  readonly action:
    | { readonly kind: "settings"; readonly label: string }
    | { readonly kind: "recheck" }
    | null;
}

export function hasProviderSetup(status: ServerProvider): boolean {
  return (
    status.driver === "antigravity" ||
    status.setup?.canAuthenticate === true ||
    status.setup?.canInstall === true
  );
}

export function incompatibleVersion(status: ServerProvider) {
  const compatibility = status.compatibilityAdvisory;
  if (status.status === "error" && status.auth.status === "unauthenticated") return null;
  return compatibility?.status === "broken" ||
    (status.status === "ready" && compatibility?.status === "unsupported")
    ? compatibility
    : null;
}

const VERSION = String.raw`v?(\d+(?:\.\d+){0,2})`;
const AT_LEAST = new RegExp(`^>=\\s*${VERSION}$`);
const CARET = new RegExp(`^\\^${VERSION}$`);
const EXACT = new RegExp(`^=?${VERSION}$`);

/** Says a semver range in words when it can; any other range stays as written. */
export function readableVersionRange(range: string, resolve: MessageResolver = m): string {
  const value = range.trim();
  const atLeast = AT_LEAST.exec(value)?.[1];
  if (atLeast) return resolve(msg("{version} or later", { version: atLeast }));
  const caret = CARET.exec(value)?.[1];
  if (caret) {
    return resolve(
      msg("{version} or a later {major}.x version", {
        version: caret,
        major: caret.split(".")[0] ?? caret,
      }),
    );
  }
  return EXACT.exec(value)?.[1] ?? value;
}

// A process that could not run its own file: the npm launcher whose platform package is missing,
// or a binary path that no longer exists.
const MISSING_FILE = /\bspawn\s+\S+\s+ENOENT\b/;
const INLINE_LIMIT = 100;

/** A detail line short enough for a row, and the raw text when the line shortens it. */
export function summarizeProviderDetail(
  text: string,
  resolve: MessageResolver = m,
): { readonly summary: string; readonly details: string | null } {
  const raw = text.trim();
  if (MISSING_FILE.test(raw)) {
    return {
      summary: resolve(msg("Its CLI can’t start. A file it needs is missing.")),
      details: raw,
    };
  }
  if (raw.length <= INLINE_LIMIT) return { summary: raw, details: null };
  const firstSentence = /^[^.]*\./.exec(raw)?.[0];
  return {
    summary:
      firstSentence && firstSentence.length <= INLINE_LIMIT && !firstSentence.includes(":")
        ? firstSentence
        : resolve(msg("Bottega couldn’t check it.")),
    details: raw,
  };
}

const HOMEBREW_STALE = /\bbrew update\b/;
const HOMEBREW_COMMAND = "brew update";

export function providerNotice(
  status: ServerProvider,
  resolve: MessageResolver = m,
): ProviderNotice | null {
  if (status.status === "disabled") return null;
  const provider = status.displayName?.trim() || formatProviderDriverKindLabel(status.driver);
  const version = status.version ?? "";
  const inApp = hasProviderSetup(status);
  const settings = (label: string) => ({ kind: "settings" as const, label });
  const notice = (fields: Partial<ProviderNotice> & Pick<ProviderNotice, "tone" | "title">) => ({
    description: null,
    command: null,
    details: null,
    action: null,
    ...fields,
  });

  if (status.auth.status === "unauthenticated") {
    return notice({
      tone: "info",
      title: resolve(msg("{provider} is signed out", { provider })),
      description: inApp
        ? resolve(msg("Sign in to keep using it on this computer."))
        : resolve(msg("Sign in with its CLI in a terminal, then check again.")),
      details: status.message ?? null,
      action: inApp ? settings(resolve(msg("Sign in"))) : { kind: "recheck" },
    });
  }

  const incompatible = incompatibleVersion(status);
  if (incompatible) {
    const target = incompatible.recommendedRange
      ? readableVersionRange(incompatible.recommendedRange, resolve)
      : incompatible.recommendedVersion;
    const update = settings(resolve(msg("Update", { $context: "verb, updates an agent CLI" })));
    const homebrew = HOMEBREW_STALE.test(incompatible.message ?? "");
    if (homebrew) {
      return notice({
        tone: incompatible.status === "broken" ? "error" : "warning",
        title: resolve(msg("{provider} {version} is out of date", { provider, version })),
        description: resolve(
          msg("Homebrew doesn’t list the new version yet. Run {command}, then update.", {
            command: HOMEBREW_COMMAND,
          }),
        ),
        command: HOMEBREW_COMMAND,
        action: update,
      });
    }
    return incompatible.status === "broken"
      ? notice({
          tone: "error",
          title: resolve(
            msg("{provider} {version} doesn’t work with Bottega", { provider, version }),
          ),
          description: target
            ? resolve(msg("Update to {target} to keep using it.", { target }))
            : resolve(msg("Update it to keep using it.")),
          action: update,
        })
      : notice({
          tone: "warning",
          title: resolve(msg("{provider} {version} is out of date", { provider, version })),
          description: target
            ? resolve(msg("Bottega needs {target}. Some features may fail.", { target }))
            : resolve(msg("Some features may fail with this version.")),
          action: update,
        });
  }

  if (!status.installed) {
    return notice({
      tone: "error",
      title: resolve(msg("{provider} isn’t installed", { provider })),
      description: resolve(msg("Install it to use it on this computer.")),
      action: settings(inApp ? resolve(msg("Install")) : resolve(msg("Open settings"))),
    });
  }

  // A ready provider gets a banner only for its version, handled above.
  if (status.status === "ready") return null;

  const detail = status.message ? summarizeProviderDetail(status.message, resolve) : null;
  return status.status === "error"
    ? notice({
        tone: "error",
        title: resolve(msg("{provider} can’t start", { provider })),
        description: detail?.summary ?? null,
        details: detail?.details ?? null,
        action: settings(resolve(msg("Set up"))),
      })
    : notice({
        tone: "warning",
        title: resolve(msg("{provider} is partly available", { provider })),
        description: detail?.summary ?? resolve(msg("Some features may not work.")),
        details: detail?.details ?? null,
        action: { kind: "recheck" },
      });
}
