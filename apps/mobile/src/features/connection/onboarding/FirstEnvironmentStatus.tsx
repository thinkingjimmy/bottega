/**
 * [INPUT]: The saved environment, its connection diagnosis, account footnote, and recovery actions.
 * [OUTPUT]: Approval, Settings-unified offline waiting card, and diagnostics card inside first setup.
 * [POS]: Shared by direct and Bottega Connect attempts after registration; a connection in progress shows the shared loader.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  ConnectionTransientError,
  connectionDiagnosisText,
  connectionErrorText,
} from "@t3tools/client-runtime/connection";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { BOTTEGA_CONNECT_NAME } from "@t3tools/shared/bottega/brand";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT, useMessages } from "gt-react-native";
import { Fragment, type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";
import { copyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { useEnvironmentPresentation } from "../../../state/presentation";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import type { WorkspaceEnvironment } from "../../../state/workspaceModel";
import { environmentAvailabilityByIdAtom } from "../../apps/workspace/environmentAvailabilityAtom";
import { useRemoteControlPausedDetail } from "../../apps/connect/RemoteControlPausedDetail";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { ConnectionDiagnosisDetails, useConnectionDiagnosis } from "../ConnectionDiagnosisDetails";
import { useRetryEnvironment } from "../useRetryEnvironment";
import { splitVerificationCodeGroups } from "./FirstEnvironmentLayout.logic";
import { OnboardingButton } from "./FirstEnvironmentPrimitives";
import {
  FirstConnectionLoading,
  FirstEnvironmentScreen,
  SetupNotice,
} from "./FirstEnvironmentScreen";

const isConnectionTransient = Schema.is(ConnectionTransientError);
const HOP_MARK = { ok: "✓", failed: "✕", unchecked: "–" } as const;

function formatOsLabel(os: string | undefined | null): string | null {
  if (!os) return null;
  const lower = os.toLowerCase();
  if (lower === "darwin" || lower === "macos") return "macOS";
  if (lower === "win32" || lower === "windows") return "Windows";
  if (lower === "linux") return "Linux";
  return os;
}

export function FirstEnvironmentStatus(props: {
  readonly environment: WorkspaceEnvironment;
  readonly busy: boolean;
  readonly setupError: string | null;
  readonly onCancel: () => void;
  readonly onSignInAgain?: () => void;
  readonly accountFootnote?: ReactNode | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const accountOnly = isHidden("non-account-pairing");
  const { environmentId, environmentLabel, isRelayManaged } = props.environment;
  const { presentation } = useEnvironmentPresentation(environmentId);
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  // bottega: The shared availability rule decides remote-control-off, so a listing that offers
  // the tunnel again falls through to the offline diagnosis with its Retry.
  const availability = useAtomValue(environmentAvailabilityByIdAtom).get(environmentId);
  const remoteControlOff = availability === "remoteControlOff";
  const remoteControlPaused = availability === "remoteControlPaused";
  const pausedDetail = useRemoteControlPausedDetail(remoteControlPaused);
  const { diagnosis, state } = useConnectionDiagnosis(environmentId, presentation);
  const retry = useRetryEnvironment();
  const [diagOpen, setDiagOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const failure = state.lastFailure;
  const awaitingApproval =
    presentation?.connection.awaitingApproval === true || failure?.reason === "approval-pending";
  const verificationCode = isConnectionTransient(failure) ? failure.verificationCode : undefined;
  const verificationGroups = verificationCode ? splitVerificationCodeGroups(verificationCode) : [];
  const authFailed =
    isRelayManaged &&
    ((failure?.reason === "authentication" && failure.hop === "relay") ||
      failure?.failureCause === "device_signed_out");
  const error = presentation ? connectionErrorText(presentation.connection, messages) : null;
  const hasFailure = !awaitingApproval && (diagnosis !== null || error !== null);
  const connecting = !awaitingApproval && !hasFailure;
  const discoveredDescriptor = Option.getOrUndefined(
    discovery.environments.get(environmentId)?.status ?? Option.none(),
  )?.descriptor;
  const machineKind = resolveEnvironmentMachineKind(
    presentation?.serverConfig ??
      (discoveredDescriptor ? { environment: discoveredDescriptor } : null),
  );
  const osLabel = formatOsLabel(
    presentation?.serverConfig?.environment.platform.os ?? discoveredDescriptor?.platform.os,
  );
  const moreInfoUrl = diagnosis?.moreInfoUrl;
  const connected = presentation?.connection.phase === "connected";
  // A pause that the listing confirms is shown at once: the loader would wait for a
  // connection that the relay refuses.
  if (!remoteControlPaused && (connected || connecting)) return <FirstConnectionLoading />;

  const handleRetry = () => {
    if (props.busy || retrying) return;
    setRetrying(true);
    void retry(environmentId).finally(() => setRetrying(false));
  };

  // bottega: Match Settings' 20px borderless grouped card only for host-offline/unreachable waits, keeping exact diagnosis screens for phone-offline, outdated-host, and relay/clock errors.
  const phoneOffline = state.network === "offline" || state.phase === "offline";
  const hostOutdated =
    presentation?.connection.phase === "unsupported" ||
    (failure?._tag === "ConnectionBlockedError" && failure.serverUpdateRequired === true);
  const nonHostCause =
    failure?.reason === "authentication" ||
    failure?.failureCause === "clock_skew" ||
    failure?.failureCause === "not_linked" ||
    failure?.failureCause === "relay_error";
  // bottega: A computer that turned remote control off is not asleep: the guidance replaces the
  // wake-it diagnosis, and the automatic relist retry covers recovery, so there is no Retry.
  // A paused computer reads the same way, with its own words: the phone cannot end the pause.
  if (remoteControlOff || remoteControlPaused) {
    const status = remoteControlPaused
      ? gt({ context: "connection status" })`Remote control paused`
      : gt`Remote control off`;
    const offMeta = [osLabel, status].filter(Boolean).join(" · ");
    return (
      <FirstEnvironmentScreen
        title={
          remoteControlPaused
            ? status
            : gt`Remote control is off on ${{ computer: environmentLabel }}`
        }
        detail={
          remoteControlPaused
            ? pausedDetail
            : gt`Turn remote control on at that computer to use it from here.`
        }
        busy={props.busy}
        footer={<>{props.accountFootnote}</>}
      >
        <View className="gap-3">
          {props.setupError ? <SetupNotice kind="error" title={props.setupError} /> : null}
          <SettingsSection>
            <ListRowLayout
              leading={
                <EnvironmentMachineSymbol
                  kind={machineKind}
                  size={22}
                  tintColorClassName="accent-icon"
                />
              }
              label={environmentLabel}
              description={offMeta}
            />
          </SettingsSection>
        </View>
      </FirstEnvironmentScreen>
    );
  }
  const isCalmOffline =
    accountOnly &&
    isRelayManaged &&
    !awaitingApproval &&
    !authFailed &&
    !phoneOffline &&
    !hostOutdated &&
    !nonHostCause;
  if (isCalmOffline) {
    const offlineMeta = [osLabel, gt`Offline`].filter(Boolean).join(" · ");
    return (
      <FirstEnvironmentScreen
        title={gt`Can’t reach ${{ computer: environmentLabel }}`}
        detail={gt`Wake it and open Bottega there. This phone will connect and open Home automatically.`}
        busy={props.busy}
        footer={
          <>
            <Button
              fullWidth
              tone="primary"
              icon="arrow.clockwise"
              disabled={props.busy || retrying}
              loading={retrying}
              label={retrying ? gt`Retrying…` : gt`Try again`}
              onPress={handleRetry}
            />
            {props.accountFootnote}
          </>
        }
      >
        <View className="gap-3">
          {props.setupError ? <SetupNotice kind="error" title={props.setupError} /> : null}

          <SettingsSection>
            <ListRowLayout
              leading={
                <EnvironmentMachineSymbol
                  kind={machineKind}
                  size={22}
                  tintColorClassName="accent-icon"
                />
              }
              label={environmentLabel}
              description={offlineMeta}
            />

            <View className="px-4 pb-3.5">
              <Text textRole="footnote" className="leading-5 text-foreground-muted">
                {gt`Once your computer is awake with Bottega open, it will connect on its own. No need to retry here.`}
              </Text>
            </View>

            {diagnosis ? (
              <>
                <RowPressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: diagOpen }}
                  onPress={() => setDiagOpen((open) => !open)}
                  className="bg-grouped-card"
                >
                  <ListRowLayout
                    label={gt`Connection details`}
                    separated
                    accessory={
                      <SymbolView
                        name={diagOpen ? "chevron.up" : "chevron.down"}
                        size={16}
                        tintColorClassName="accent-chevron"
                        type="monochrome"
                        weight="semibold"
                      />
                    }
                  />
                </RowPressable>
                {diagOpen ? (
                  <View className="px-4 pb-3.5">
                    <View className="rounded-[13px] bg-card p-3.5">
                      <ConnectionDiagnosisDetails
                        hostLabel={environmentLabel}
                        diagnosis={diagnosis}
                      />
                    </View>
                  </View>
                ) : null}
              </>
            ) : null}
          </SettingsSection>
        </View>
      </FirstEnvironmentScreen>
    );
  }

  const title = awaitingApproval
    ? gt`Waiting for approval`
    : (diagnosis?.headline ?? gt`Could not reach your computer`);

  const detail = awaitingApproval
    ? gt`Approve this device in Sharing & access on your computer. It will connect automatically.`
    : (diagnosis?.steps[0] ??
      error ??
      gt`Your computer may be asleep or Bottega isn’t running there right now.`);

  return (
    <FirstEnvironmentScreen
      title={title}
      detail={detail}
      onBack={props.onCancel}
      busy={props.busy}
      footer={
        <>
          {authFailed && props.onSignInAgain ? (
            <OnboardingButton
              fullWidth
              tone="primary"
              disabled={props.busy}
              label={gt`Sign in again`}
              onPress={props.onSignInAgain}
            />
          ) : hasFailure ? (
            <OnboardingButton
              fullWidth
              tone="primary"
              icon="arrow.clockwise"
              disabled={props.busy}
              label={gt`Try again`}
              onPress={() => void retry(environmentId)}
            />
          ) : null}
          <OnboardingButton
            fullWidth
            tone="ghost"
            disabled={props.busy}
            label={gt`Cancel connection`}
            onPress={props.onCancel}
          />
        </>
      }
    >
      <View className="gap-3">
        {props.setupError ? <SetupNotice kind="error" title={props.setupError} /> : null}

        <View
          className={cn(
            "overflow-hidden rounded-[10px] border bg-card",
            hasFailure ? "border-danger-border" : "border-border",
          )}
        >
          {/* Unified identity header */}
          <View className="flex-row items-center gap-3 px-3.5 py-3">
            <View className="size-9 items-center justify-center rounded-lg border border-border-subtle bg-subtle">
              <EnvironmentMachineSymbol
                kind={machineKind}
                size={17}
                tintColorClassName="accent-foreground"
              />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-[14.5px] font-t3-semibold text-foreground" numberOfLines={1}>
                {environmentLabel}
              </Text>
              <View className="flex-row items-center gap-1.5">
                <View
                  className={cn(
                    "size-[6.5px] rounded-full",
                    hasFailure ? "bg-danger-foreground" : "bg-warning-foreground",
                  )}
                />
                <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                  {isRelayManaged ? BOTTEGA_CONNECT_NAME : gt`Direct connection`}
                </Text>
              </View>
            </View>
            {awaitingApproval ? (
              <View className="size-7 items-center justify-center rounded-md bg-subtle">
                <SymbolView
                  name="checkmark.shield"
                  size={14}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              </View>
            ) : hasFailure ? (
              <View className="size-7 items-center justify-center rounded-md bg-danger">
                <SymbolView
                  name="exclamationmark.circle"
                  size={14}
                  tintColorClassName="accent-danger-foreground"
                  type="monochrome"
                />
              </View>
            ) : null}
          </View>

          <View className="h-px bg-border-subtle" />

          {/* Unified status body: approval code or expanded diagnostics */}
          {awaitingApproval ? (
            <View className="gap-3 bg-drawer px-3.5 py-3.5">
              {verificationCode && verificationGroups.length > 0 ? (
                <>
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-t3-semibold text-foreground-muted">
                      {gt`Verification code`}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        copyTextWithHaptic(verificationCode, {
                          target: "connection-verification-code",
                        })
                      }
                      className="flex-row items-center gap-1 rounded-md border border-border bg-card px-2 py-1 active:opacity-70"
                    >
                      <SymbolView
                        name="doc.on.doc"
                        size={12}
                        tintColorClassName="accent-foreground"
                        type="monochrome"
                      />
                      <Text className="text-3xs font-t3-medium text-foreground">{gt`Copy`}</Text>
                    </Pressable>
                  </View>
                  <View
                    accessibilityLabel={verificationCode}
                    className="w-full flex-row items-center justify-center gap-1"
                  >
                    {verificationGroups.map((group, groupIndex) => (
                      <Fragment key={group.id}>
                        {groupIndex > 0 ? (
                          <Text
                            accessible={false}
                            accessibilityElementsHidden
                            importantForAccessibility="no"
                            className="shrink-0 px-0.5 font-mono text-sm font-t3-semibold text-foreground-muted"
                          >
                            -
                          </Text>
                        ) : null}
                        {group.cells.map((cell) => (
                          <View
                            key={cell.id}
                            className="h-11 min-w-0 max-w-9 flex-1 items-center justify-center rounded-lg border border-border bg-card"
                          >
                            <Text
                              selectable
                              numberOfLines={1}
                              className="font-mono text-base font-t3-semibold text-foreground"
                            >
                              {cell.character}
                            </Text>
                          </View>
                        ))}
                      </Fragment>
                    ))}
                  </View>
                  <Text className="text-center text-xs text-foreground-muted">
                    {gt`Match these digits on your computer before approving.`}
                  </Text>
                </>
              ) : (
                <Text className="text-xs leading-relaxed text-foreground-muted">
                  {gt`Waiting for approval on your computer. Once approved, this device opens Home automatically.`}
                </Text>
              )}
            </View>
          ) : (
            <View className="gap-3 bg-drawer px-3.5 py-3.5">
              {diagnosis ? (
                <>
                  <View className="gap-1">
                    {diagnosis.hops.map((hop) => (
                      <Text
                        key={hop.hop}
                        className={cn(
                          "text-xs",
                          hop.result === "failed"
                            ? "font-t3-medium text-danger-foreground"
                            : "text-foreground-muted",
                        )}
                      >
                        {hop.result === "failed"
                          ? gt`${{ mark: HOP_MARK[hop.result] }}  ${{ hop: hop.label }} · Failed`
                          : hop.result === "unchecked"
                            ? gt`${{ mark: HOP_MARK[hop.result] }}  ${{ hop: hop.label }} · Not checked`
                            : `${HOP_MARK[hop.result]}  ${hop.label}`}
                      </Text>
                    ))}
                  </View>

                  {diagnosis.steps.length > 0 ? (
                    <View className="gap-1">
                      <Text className="text-3xs font-t3-semibold text-foreground">
                        <T>What to try</T>
                      </Text>
                      {diagnosis.steps.map((step, index) => (
                        <Text key={step} className="text-xs leading-relaxed text-foreground-muted">
                          {`${index + 1}. ${step}`}
                        </Text>
                      ))}
                    </View>
                  ) : null}

                  <View className="rounded-md border border-border-subtle bg-card px-2.5 py-2">
                    <Text selectable className="font-mono text-3xs leading-4 text-foreground-muted">
                      {diagnosis.facts.map(([label, value]) => `${label}: ${value}`).join("\n")}
                    </Text>
                  </View>

                  <View className="gap-2">
                    <OnboardingButton
                      fullWidth
                      size="sm"
                      tone="outline"
                      icon="doc.on.doc"
                      label={gt`Copy diagnostics`}
                      onPress={() => {
                        copyTextWithHaptic(connectionDiagnosisText(environmentLabel, diagnosis), {
                          target: "connection-diagnostics",
                        });
                      }}
                    />
                    {moreInfoUrl ? (
                      <OnboardingButton
                        fullWidth
                        size="sm"
                        tone="ghost"
                        icon="safari"
                        label={gt`More info`}
                        onPress={() => void tryOpenExternalUrl(moreInfoUrl)}
                      />
                    ) : null}
                  </View>
                </>
              ) : (
                <Text className="text-xs leading-relaxed text-danger-foreground">
                  {error ?? gt`Could not connect`}
                </Text>
              )}
            </View>
          )}
        </View>
      </View>
    </FirstEnvironmentScreen>
  );
}
