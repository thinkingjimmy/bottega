import { isProviderCheckPending } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { useAtomValue } from "@effect/atom-react";
import { mSource, msg, useGT, useMessages } from "gt-react";
import { memo, useRef, useState, useSyncExternalStore } from "react";
import { CircleAlertIcon, KeyRoundIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "../ui/button";
import type { MessageResolver } from "../../i18n/messages";
import { formatProviderDriverKindLabel } from "../../providerModels";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { RefreshIcon } from "../ui/refresh-icon";
// bottega: One banner layout and plain copy for every provider state.
import { NoticeBanner, NoticeCommand } from "../../bottega/notices/NoticeBanner";
import {
  hasProviderSetup,
  incompatibleVersion as getIncompatibleVersion,
  providerNotice,
} from "../../bottega/notices/providerNotice.logic";

export { hasProviderSetup };

// The description names the command once; that spot becomes the copyable chip.
function withCommandChip(description: string | null, command: string | null) {
  if (description === null || command === null || !description.includes(command))
    return description;
  const [before, ...after] = description.split(command);
  return (
    <>
      {before}
      <NoticeCommand command={command} />
      {after.join(command)}
    </>
  );
}

export function getProviderStatusBannerKey(status: ServerProvider | null): string | null {
  // bottega: Skip provider status banners while a provider's first health check is still pending.
  if (!status || status.status === "disabled" || isProviderCheckPending(status)) return null;
  const incompatible = getIncompatibleVersion(status);
  if (incompatible) {
    return [
      status.instanceId,
      incompatible.status,
      status.version ?? "",
      incompatible.message ?? "",
    ].join("\u0000");
  }
  if (status.status === "ready") return null;
  // Antigravity validates credentials at session start; unknown restart auth is not failure.
  if (
    status.driver === "antigravity" &&
    status.installed &&
    status.status === "warning" &&
    status.auth.status === "unknown"
  ) {
    return null;
  }
  return [status.instanceId, status.status, status.auth.status, status.message ?? ""].join(
    "\u0000",
  );
}

export function shouldShowProviderStatusBanner(
  status: ServerProvider | null,
  isDismissed: boolean,
): boolean {
  return getProviderStatusBannerKey(status) !== null && !isDismissed;
}

// Built-in instance ids such as `codex` repeat across environments.
export function getProviderStatusDismissalKey(
  environmentId: string | undefined,
  status: ServerProvider | null,
): string | null {
  const bannerKey = getProviderStatusBannerKey(status);
  return bannerKey === null ? null : `${environmentId ?? ""}\u0000${bannerKey}`;
}

// A dismissal lasts the session, not one view, so opening another thread cannot bring it back.
const sessionDismissedProviderStatusBannerKeys = new Set<string>();
const dismissalListeners = new Set<() => void>();

export function dismissProviderStatusBannerForSession(bannerKey: string | null): void {
  if (bannerKey === null || sessionDismissedProviderStatusBannerKeys.has(bannerKey)) return;
  sessionDismissedProviderStatusBannerKeys.add(bannerKey);
  for (const listener of dismissalListeners) listener();
}

export function isProviderStatusBannerDismissedForSession(bannerKey: string | null): boolean {
  return bannerKey !== null && sessionDismissedProviderStatusBannerKeys.has(bannerKey);
}

function subscribeToDismissals(listener: () => void) {
  dismissalListeners.add(listener);
  return () => dismissalListeners.delete(listener);
}

export function useProviderStatusBannerDismissed(bannerKey: string | null): boolean {
  return useSyncExternalStore(subscribeToDismissals, () =>
    isProviderStatusBannerDismissedForSession(bannerKey),
  );
}

/** Components pass `useMessages()` so the message follows a language switch. */
export function getProviderStatusMessage(
  status: ServerProvider,
  resolve: MessageResolver = mSource,
): string {
  if (
    status.auth.status !== "unauthenticated" &&
    status.compatibilityAdvisory?.status === "broken" &&
    status.compatibilityAdvisory.message
  ) {
    return status.compatibilityAdvisory.message;
  }
  if (status.message) return status.message;
  const providerName = status.displayName?.trim() || formatProviderDriverKindLabel(status.driver);
  if (!status.installed && hasProviderSetup(status)) {
    return resolve(
      msg`Open provider setup to install ${{ provider: formatProviderDriverKindLabel(status.driver) }} on this environment.`,
    );
  }
  if (status.auth.status === "unauthenticated") {
    if (hasProviderSetup(status)) {
      return status.driver === "antigravity"
        ? resolve(msg("Open provider setup to sign in with Google."))
        : resolve(msg("Open provider setup to sign in."));
    }
    return resolve(msg("Sign in via the CLI to authenticate again."));
  }
  return status.status === "ready"
    ? resolve(msg("No models are available for this provider."))
    : status.status === "error"
      ? resolve(msg`${{ provider: providerName }} provider is unavailable.`)
      : resolve(msg`${{ provider: providerName }} provider has limited availability.`);
}

export const ProviderStatusBanner = memo(function ProviderStatusBanner({
  environmentId,
  onDismiss,
  onOpenProviderSetup,
  status,
}: {
  environmentId: EnvironmentId;
  onDismiss: () => void;
  onOpenProviderSetup?: (instanceId: ProviderInstanceId) => void;
  status: ServerProvider | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const canRefresh = useAtomValue(serverEnvironment.refreshProviders.permissionAtom(environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    label: "Refresh provider status",
  });
  const refreshingRef = useRef(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refresh = async () => {
    if (!status || !canRefresh || refreshingRef.current) return;
    refreshingRef.current = true;
    setIsRefreshing(true);
    await refreshProviders({
      environmentId,
      input: { instanceId: status.instanceId, refreshModels: true },
    });
    refreshingRef.current = false;
    setIsRefreshing(false);
  };

  if (!status || getProviderStatusBannerKey(status) === null) {
    return null;
  }
  const notice = providerNotice(status, messages);
  if (notice === null) return null;

  const providerName = status.displayName?.trim() || formatProviderDriverKindLabel(status.driver);
  const action =
    notice.action?.kind === "settings" ? (
      onOpenProviderSetup ? (
        <Button size="xs" variant="outline" onClick={() => onOpenProviderSetup(status.instanceId)}>
          {notice.action.label}
        </Button>
      ) : null
    ) : notice.action?.kind === "recheck" ? (
      <Button
        size="xs"
        variant="outline"
        aria-label={gt`Check ${{ provider: providerName }} again`}
        disabled={!canRefresh || isRefreshing}
        onClick={() => void refresh()}
      >
        <RefreshIcon refreshing={isRefreshing} />
        {isRefreshing ? gt`Checking…` : gt`Check again`}
      </Button>
    ) : null;

  return (
    <NoticeBanner
      tone={notice.tone}
      icon={
        notice.tone === "info" ? (
          <KeyRoundIcon />
        ) : notice.tone === "warning" ? (
          <TriangleAlertIcon />
        ) : (
          <CircleAlertIcon />
        )
      }
      title={notice.title}
      description={withCommandChip(notice.description, notice.command)}
      details={notice.details}
      action={action}
      dismissLabel={gt`Dismiss ${{ provider: providerName }} notice`}
      onDismiss={onDismiss}
    />
  );
});
