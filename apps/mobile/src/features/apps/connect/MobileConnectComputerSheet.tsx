/**
 * [INPUT]: Selected MobileConnectComputer, sibling computers, update availability, and toggle/retry/rename/update/sign-out handlers.
 * [OUTPUT]: Native mobile Settings sheet for managing a connected computer (online, cross-computer agent delegation, offline recovery, paused explanation without a retry, incompatible notice, disconnected toggle, rename/icon, update, sign out).
 * [POS]: Presented when tapping a computer in the Mobile Connect tree.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isOfflineLikeAvailability } from "@t3tools/client-runtime/bottega/environment-availability";
import { connectionErrorText, connectionRecoveryText } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Sheet } from "../../../components/ui/Sheet";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import type { EnvironmentPresentation } from "../../../state/environments";
import {
  ConnectionDiagnosisDetails,
  useConnectionDiagnosis,
} from "../../connection/ConnectionDiagnosisDetails";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import { IosSettingsStyleContext } from "../settings/iosSettingsStyle";
import { MobileConnectDelegationSection } from "./MobileConnectDelegationSection";
import { remoteControlStatusText } from "./remoteControlStatus";
import { RemoteControlPausedDetail } from "./RemoteControlPausedDetail";
import type { MobileConnectComputer } from "./mobileConnect.logic";

const PICKABLE_ICONS = [
  "laptop",
  "desktop",
  "server",
  "cloud",
] as const satisfies ReadonlyArray<EnvironmentMachineKind>;

function OfflineDiagnosisDisclosure({
  environmentId,
  hostLabel,
  presentation,
}: {
  readonly environmentId: EnvironmentId;
  readonly hostLabel: string;
  readonly presentation: EnvironmentPresentation;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const { diagnosis } = useConnectionDiagnosis(environmentId, presentation);
  if (!diagnosis) return null;

  return (
    <>
      <RowPressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        className="bg-grouped-card"
      >
        <ListRowLayout
          label={gt`Connection details`}
          separated
          accessory={
            <SymbolView
              name={open ? "chevron.up" : "chevron.down"}
              size={16}
              tintColorClassName="accent-chevron"
              type="monochrome"
              weight="semibold"
            />
          }
        />
      </RowPressable>
      {open ? (
        <View className="px-4 pb-3.5">
          <View className="rounded-[13px] bg-card p-3.5">
            <ConnectionDiagnosisDetails hostLabel={hostLabel} diagnosis={diagnosis} />
          </View>
        </View>
      ) : null}
    </>
  );
}

export function MobileConnectComputerSheet({
  computer,
  otherComputers = [],
  updateVersion,
  updating,
  onClose,
  onToggleUse,
  onRetryComputer,
  onSaveIdentity,
  onRunUpdate,
  onSignOutComputer,
  onSignOutAccount,
}: {
  readonly computer: MobileConnectComputer | null;
  readonly otherComputers?: ReadonlyArray<MobileConnectComputer>;
  readonly updateVersion: string | null;
  readonly updating: boolean;
  readonly onClose: () => void;
  readonly onToggleUse: (computer: MobileConnectComputer, nextEnabled: boolean) => Promise<void>;
  readonly onRetryComputer: (computer: MobileConnectComputer) => Promise<void>;
  readonly onSaveIdentity: (
    computer: MobileConnectComputer,
    patch: { readonly name: string; readonly icon: EnvironmentMachineKind },
  ) => Promise<void>;
  readonly onRunUpdate: (computer: MobileConnectComputer) => Promise<void>;
  readonly onSignOutComputer: (computer: MobileConnectComputer) => Promise<boolean>;
  readonly onSignOutAccount: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  const [renameOpen, setRenameOpen] = useState(false);
  const [draftName, setDraftName] = useState(computer?.name ?? "");
  const [draftIcon, setDraftIcon] = useState<EnvironmentMachineKind>(
    computer && PICKABLE_ICONS.includes(computer.icon as (typeof PICKABLE_ICONS)[number])
      ? computer.icon
      : "desktop",
  );
  const [retrying, setRetrying] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!computer) return null;

  const isOnline = computer.online && computer.status === "online";
  // The shared answer: while it says paused, nothing here retries, whatever was refused before.
  const isPaused = computer.status === "remoteControlPaused";
  const recovery = isPaused
    ? null
    : connectionRecoveryText(
        computer.environment?.connection.lastKnown ?? computer.environment?.connection,
        messages,
      );
  const isReconnecting =
    computer.status === "reconnecting" ||
    computer.status === "syncing" ||
    computer.status === "authorization";
  const isConnecting = computer.status === "connecting" || isReconnecting;
  const isOffline = isOfflineLikeAvailability(computer.status);
  const showRetry =
    !isPaused && computer.status !== "authorization" && computer.status !== "syncing";
  const isIncompatible = computer.status === "incompatible";
  const isBlockedError = computer.environment?.connection.phase === "error";
  const showUseSwitch = isOnline || computer.status === "disconnected";

  const statusText =
    recovery ??
    (computer.status === "online"
      ? gt`Online`
      : isReconnecting
        ? gt`Reconnecting…`
        : isConnecting
          ? gt`Connecting…`
          : isIncompatible
            ? gt`Update required`
            : computer.status === "disconnected"
              ? gt`Disconnected`
              : isPaused
                ? gt({ context: "connection status" })`Remote control paused`
                : computer.connectRefusal === "signed_out"
                  ? gt`Sign in again`
                  : computer.connectRefusal === "disconnected"
                    ? gt`Disconnected on computer`
                    : gt`Offline`);
  const metaText = [
    computer.os,
    statusText,
    remoteControlStatusText(computer.managedIssue, gt),
    computer.version,
  ]
    .filter(Boolean)
    .join(" · ");

  const handleToggleRename = () => {
    if (!isOnline) return;
    if (!renameOpen) {
      setDraftName(computer.name);
      setDraftIcon(
        PICKABLE_ICONS.includes(computer.icon as (typeof PICKABLE_ICONS)[number])
          ? computer.icon
          : "desktop",
      );
    }
    setRenameOpen((open) => !open);
  };

  const handleSaveRename = async () => {
    const trimmed = draftName.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      await onSaveIdentity(computer, { name: trimmed, icon: draftIcon });
      setRenameOpen(false);
    } catch (error) {
      setBusy(false);
      throw error;
    }
    setBusy(false);
  };

  const handleRetry = () => {
    if (busy || retrying) return;
    setRetrying(true);
    void onRetryComputer(computer).finally(() => setRetrying(false));
  };

  const handleDisconnect = () => {
    if (busy) return;
    setBusy(true);
    void onToggleUse(computer, false).finally(() => setBusy(false));
  };

  const handleSignOutPress = () => {
    Dialog.alert(
      gt`Sign ${{ computer: computer.name }} out of your account?`,
      gt`It will be removed from all of your devices until you sign in on it again.`,
      [
        { text: gt`Cancel`, style: "cancel" },
        {
          text: gt`Sign it out`,
          style: "destructive",
          onPress: () => {
            setBusy(true);
            void onSignOutComputer(computer)
              .then((signedOut) => {
                if (signedOut) onClose();
              })
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  return (
    <Sheet
      title={computer.name}
      headerStyle="centered-close"
      onClose={onClose}
      dismissDisabled={busy}
    >
      <IosSettingsStyleContext value>
        <NativeScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          className="flex-1"
          contentContainerClassName="gap-5 px-4 pt-1"
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 18) + 24,
          }}
        >
          <SettingsSection>
            <ListRowLayout
              leading={
                <EnvironmentMachineSymbol
                  kind={computer.icon}
                  size={22}
                  tintColorClassName="accent-icon"
                />
              }
              label={computer.name}
              description={metaText}
            />

            {/* Offline / Connecting: seamless status summary (no first divider) + single hairline above Connection details */}
            {isOffline || isConnecting ? (
              <>
                <View className="px-4 pb-3.5">
                  {isPaused ? (
                    <RemoteControlPausedDetail textRole="footnote" className="leading-5" />
                  ) : (
                    <Text textRole="footnote" className="leading-5 text-foreground-muted">
                      {computer.status === "authorization"
                        ? gt`Connection authorization is unavailable. Bottega will retry automatically.`
                        : computer.status === "syncing"
                          ? gt`Showing cached threads until the update finishes.`
                          : computer.connectRefusal === "signed_out"
                            ? gt`This device was signed out on ${{ computer: computer.name }}. Sign out of your account and sign in again on this device to reconnect.`
                            : computer.connectRefusal === "disconnected"
                              ? gt`${{ computer: computer.name }} disconnected this device. Open Connect settings on ${{ computer: computer.name }} to allow this device again.`
                              : isReconnecting
                                ? gt`Reconnecting…`
                                : isConnecting
                                  ? gt`Connecting to ${{ machine: computer.name }}…`
                                  : isBlockedError
                                    ? gt`Can’t connect to ${{ computer: computer.name }}. Automatic reconnect is paused. Open connection details to see what to try.`
                                    : gt`Bottega will retry automatically. Cached chats stay available.`}
                    </Text>
                  )}
                </View>
                {computer.environment && !isPaused ? (
                  <OfflineDiagnosisDisclosure
                    environmentId={computer.environmentId}
                    hostLabel={computer.name}
                    presentation={computer.environment}
                  />
                ) : null}
              </>
            ) : null}

            {/* Incompatible: seamless update notice (no first divider) */}
            {isIncompatible ? (
              <View className="px-4 pb-3.5">
                <Text textRole="footnote" className="leading-5 text-foreground-muted">
                  {computer.incompatibility === "client-outdated"
                    ? computer.version
                      ? gt`${{ computer: computer.name }} is running a newer version of Bottega (${{ version: computer.version }}). Update Bottega on this phone to connect.`
                      : gt`${{ computer: computer.name }} is running a newer version of Bottega. Update Bottega on this phone to connect.`
                    : computer.incompatibility === "incompatible"
                      ? ((computer.environment
                          ? connectionErrorText(computer.environment.connection, messages)
                          : null) ??
                        gt`This phone and ${{ computer: computer.name }} are running incompatible versions of Bottega. Update Bottega to connect.`)
                      : computer.version
                        ? gt`This computer is running an older version of Bottega (${{ version: computer.version }}) and can’t connect right now. Open Bottega on that computer to update.`
                        : gt`This computer is running an older version of Bottega and can’t connect right now. Open Bottega on that computer to update.`}
                </Text>
              </View>
            ) : null}

            {/* Online / Disconnected: Use switch */}
            {showUseSwitch ? (
              <SettingsSwitchRow
                label={gt`Use it from this phone`}
                subtitle={gt`Connect directly. Turn off to hide from each other.`}
                separated
                value={computer.enabled}
                disabled={busy}
                onValueChange={(nextValue) => {
                  setBusy(true);
                  void onToggleUse(computer, nextValue).finally(() => setBusy(false));
                }}
              />
            ) : null}

            {/* Online only: Rename and icon */}
            {isOnline ? (
              <>
                <RowPressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={handleToggleRename}
                  className="bg-grouped-card"
                >
                  <ListRowLayout
                    label={gt`Rename and icon`}
                    separated
                    accessory={
                      <SymbolView
                        name={renameOpen ? "chevron.down" : "chevron.right"}
                        size={16}
                        tintColorClassName="accent-chevron"
                        type="monochrome"
                        weight="semibold"
                      />
                    }
                  />
                </RowPressable>

                {renameOpen ? (
                  <View className="gap-3 px-4 pt-1 pb-4">
                    <View className="flex-row items-center gap-2">
                      <AppTextInput
                        accessibilityLabel={gt`Computer name`}
                        value={draftName}
                        onChangeText={setDraftName}
                        editable={!busy}
                        returnKeyType="done"
                        onSubmitEditing={() => void handleSaveRename()}
                        className="min-h-10 flex-1 rounded-xl px-3 py-2 text-sm"
                      />
                      <Button
                        label={gt`Save`}
                        tone="contrast"
                        size="compact"
                        disabled={busy || draftName.trim().length === 0}
                        onPress={() => void handleSaveRename()}
                      />
                    </View>
                    <View className="flex-row items-center gap-2">
                      {PICKABLE_ICONS.map((iconKind) => {
                        const selected = draftIcon === iconKind;
                        return (
                          <Pressable
                            key={iconKind}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                            onPress={() => setDraftIcon(iconKind)}
                            className={
                              selected
                                ? "size-10 items-center justify-center rounded-xl bg-foreground"
                                : "size-10 items-center justify-center rounded-xl border border-border-subtle bg-card"
                            }
                          >
                            <EnvironmentMachineSymbol
                              kind={iconKind}
                              size={18}
                              tintColorClassName={selected ? "accent-screen" : "accent-icon-muted"}
                            />
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {updateVersion ? (
                  <ListRowLayout
                    label={gt`Update to ${{ version: updateVersion }}`}
                    description={
                      computer.version
                        ? gt`Current version ${{ version: computer.version }}`
                        : undefined
                    }
                    separated
                    accessory={
                      <Button
                        label={updating ? gt`Updating…` : gt`Update`}
                        tone="contrast"
                        size="compact"
                        disabled={busy || updating}
                        loading={updating}
                        onPress={() => void onRunUpdate(computer)}
                      />
                    }
                  />
                ) : null}
              </>
            ) : null}
          </SettingsSection>

          {/* Offline / Connecting: native full-width Retry + Disconnect action group */}
          {/* Disconnect needs a saved environment; a discovery-only computer has none, and a
              paused computer has no Retry: the phone cannot end a pause. The section goes away
              entirely when no row inside it applies. */}
          {(isOffline || isConnecting) && (showRetry || computer.environment !== null) ? (
            <SettingsSection>
              {computer.connectRefusal === "signed_out" && !isPaused ? (
                <ListActionRow
                  leading={
                    <SymbolView
                      name="person.crop.circle"
                      size={18}
                      tintColorClassName="accent-icon"
                      type="monochrome"
                    />
                  }
                  label={gt`Sign out to reconnect`}
                  disabled={busy}
                  onPress={onSignOutAccount}
                />
              ) : null}
              {!showRetry ? null : (
                <ListActionRow
                  leading={
                    <SymbolView
                      name="arrow.clockwise"
                      size={18}
                      tintColorClassName="accent-icon"
                      type="monochrome"
                    />
                  }
                  label={retrying ? gt`Retrying…` : gt`Retry now`}
                  separated={computer.connectRefusal === "signed_out"}
                  loading={retrying}
                  disabled={busy}
                  onPress={handleRetry}
                />
              )}
              {computer.environment !== null ? (
                <ListActionRow
                  leading={
                    <SymbolView
                      name="slash.circle"
                      size={18}
                      tintColorClassName="accent-icon-muted"
                      type="monochrome"
                    />
                  }
                  label={gt`Disconnect from this phone`}
                  separated={showRetry}
                  disabled={busy || retrying}
                  onPress={handleDisconnect}
                />
              ) : null}
            </SettingsSection>
          ) : null}

          {isOnline ? (
            <MobileConnectDelegationSection computer={computer} otherComputers={otherComputers} />
          ) : null}

          <SettingsSection>
            <ListActionRow
              label={gt`Sign it out of my account`}
              tone="danger"
              disabled={busy}
              onPress={handleSignOutPress}
            />
          </SettingsSection>
        </NativeScrollView>
      </IosSettingsStyleContext>
    </Sheet>
  );
}
