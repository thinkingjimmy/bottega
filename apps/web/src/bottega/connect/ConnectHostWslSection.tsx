/**
 * [INPUT]: Desktop WSL bridge state and Windows platform capabilities.
 * [OUTPUT]: Windows-only "Also use Linux (WSL)" switch and distro selector inside the This computer detail card.
 * [POS]: Rendered at the bottom of ConnectDeviceDetailPanel when the host computer is selected on Windows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { AuthEnvironmentMaintainScope } from "@t3tools/contracts/auth";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import {
  applyWslEnableSelection,
  isWslSettingsRowVisible,
} from "~/components/settings/ConnectionsSettings.logic";
import { useSettingsSearchTarget } from "~/components/settings/settingsLayout";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { desktopWslAccessStateAtom, refreshDesktopWslState } from "~/state/desktopWslState";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";

export function ConnectHostWslSection() {
  const gt = useGT();
  const m = useMessages();
  const bridge = window.desktopBridge;
  const primaryId = usePrimaryEnvironmentId();
  const canMaintain = useEnvironmentScope(primaryId, AuthEnvironmentMaintainScope);
  const wslQuery = useEnvironmentQuery(
    bridge && primaryId !== null ? desktopWslAccessStateAtom : null,
    m,
  );
  const searchTarget = useSettingsSearchTarget<HTMLDivElement>("wsl-backend");
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  const state = wslQuery.data;
  if (!bridge || !canMaintain || !isWslSettingsRowVisible({ state, error: wslQuery.error })) {
    return null;
  }

  const runChange = async (apply: () => Promise<unknown>): Promise<boolean> => {
    if (!primaryId || !readEnvironmentScope(primaryId, AuthEnvironmentMaintainScope)) return false;
    setUpdating(true);
    setError(null);
    let ok = false;
    try {
      await apply();
      refreshDesktopWslState();
      ok = true;
    } catch (cause) {
      setError(thrownErrorMessage(cause, m) ?? gt`Could not update Linux (WSL) setting.`);
      refreshDesktopWslState();
    }
    setUpdating(false);
    return ok;
  };

  if (!state) {
    return (
      <div
        id="wsl-backend"
        ref={searchTarget}
        tabIndex={-1}
        className="border-t border-border/70 px-4 py-3 text-xs text-destructive outline-none"
      >
        {wslQuery.error}
      </div>
    );
  }

  const defaultDistro =
    state.distros.find((d) => d.isDefault)?.name ?? state.distros[0]?.name ?? null;
  const activeDistro = state.distro ?? defaultDistro;

  return (
    <div
      id="wsl-backend"
      ref={searchTarget}
      tabIndex={-1}
      className="flex flex-col gap-2.5 border-t border-border/70 px-4 py-3.5 outline-none"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">
            <T>Also use Linux (WSL)</T>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <T>Bottega restarts once when changing this setting.</T>
          </p>
          {(error ?? state.preflightError) ? (
            <p className="mt-1 text-xs text-destructive">{error ?? state.preflightError}</p>
          ) : null}
        </div>
        <Switch
          aria-label={gt`Also use Linux (WSL)`}
          checked={state.enabled}
          disabled={updating || (!state.available && !state.enabled)}
          onCheckedChange={(nextEnabled) => {
            setConfirmation({
              title: nextEnabled ? gt`Turn on Linux (WSL)?` : gt`Turn off Linux (WSL)?`,
              description: gt`Bottega will restart once. Running agents will stop.`,
              action: nextEnabled ? gt`Restart and turn on` : gt`Restart and turn off`,
              destructive: !nextEnabled,
              run: () =>
                runChange(async () => {
                  if (nextEnabled) {
                    await applyWslEnableSelection({
                      bridge,
                      mode: "both",
                      nextDistro: activeDistro,
                      persistedDistro: state.distro,
                    });
                  } else {
                    await bridge.setWslBackendEnabled(false);
                    if (state.wslOnly) await bridge.setWslOnly(false);
                  }
                }),
            });
          }}
        />
      </div>

      {state.enabled && state.available && state.distros.length > 0 ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/40 px-3 py-2">
          <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" />
            <span>{activeDistro ?? gt`Default Linux`}</span>
          </span>
          <Select
            value={activeDistro ?? ""}
            disabled={updating}
            onValueChange={(next) => {
              if (!next || next === activeDistro) return;
              setConfirmation({
                title: gt`Switch Linux distribution to ${{ distro: next }}?`,
                description: gt`Bottega will restart once to switch distributions.`,
                action: gt`Restart and switch`,
                destructive: false,
                run: () => runChange(() => bridge.setWslDistro(next)),
              });
            }}
          >
            <SelectTrigger size="xs" className="w-36" aria-label={gt`Linux distribution`}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup align="end">
              {state.distros.map((distro) => (
                <SelectItem key={distro.name} value={distro.name}>
                  {distro.name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      ) : null}

      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  );
}
