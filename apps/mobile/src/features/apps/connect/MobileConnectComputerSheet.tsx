/**
 * [INPUT]: Selected MobileConnectComputer, update availability, and toggle/rename/update/sign-out handlers.
 * [OUTPUT]: Native mobile Settings sheet for managing a connected computer (toggle, rename/icon, update, sign out).
 * [POS]: Presented when tapping a computer in the Mobile Connect tree.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentMachineKind } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Sheet } from "../../../components/ui/Sheet";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import type { MobileConnectComputer } from "./mobileConnect.logic";

const PICKABLE_ICONS = [
  "laptop",
  "desktop",
  "server",
  "cloud",
] as const satisfies ReadonlyArray<EnvironmentMachineKind>;

export function MobileConnectComputerSheet({
  computer,
  updateVersion,
  updating,
  onClose,
  onToggleUse,
  onSaveIdentity,
  onRunUpdate,
  onSignOutComputer,
}: {
  readonly computer: MobileConnectComputer | null;
  readonly updateVersion: string | null;
  readonly updating: boolean;
  readonly onClose: () => void;
  readonly onToggleUse: (computer: MobileConnectComputer, nextEnabled: boolean) => Promise<void>;
  readonly onSaveIdentity: (
    computer: MobileConnectComputer,
    patch: { readonly name: string; readonly icon: EnvironmentMachineKind },
  ) => Promise<void>;
  readonly onRunUpdate: (computer: MobileConnectComputer) => Promise<void>;
  readonly onSignOutComputer: (computer: MobileConnectComputer) => Promise<void>;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const [renameOpen, setRenameOpen] = useState(false);
  const [draftName, setDraftName] = useState(computer?.name ?? "");
  const [draftIcon, setDraftIcon] = useState<EnvironmentMachineKind>(
    computer && PICKABLE_ICONS.includes(computer.icon as (typeof PICKABLE_ICONS)[number])
      ? computer.icon
      : "desktop",
  );
  const [busy, setBusy] = useState(false);

  if (!computer) return null;

  const statusText =
    computer.status === "online"
      ? gt`Online`
      : computer.status === "disconnected"
        ? gt`Disconnected`
        : gt`Offline`;
  const metaText = [computer.os, statusText, computer.version].filter(Boolean).join(" · ");

  const handleToggleRename = () => {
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
              .then(() => onClose())
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  return (
    <Sheet title={computer.name} onClose={onClose} dismissDisabled={busy}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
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

          <RowPressable
            accessibilityRole="button"
            disabled={busy || !computer.online}
            onPress={handleToggleRename}
            className="bg-grouped-card"
          >
            <ListRowLayout
              label={gt`Rename and icon`}
              disabled={!computer.online}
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

          {computer.online && updateVersion ? (
            <ListRowLayout
              label={gt`Update to ${{ version: updateVersion }}`}
              description={
                computer.version ? gt`Current version ${{ version: computer.version }}` : undefined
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
        </SettingsSection>

        <SettingsSection>
          <ListActionRow
            label={gt`Sign it out of my account`}
            tone="danger"
            disabled={busy}
            onPress={handleSignOutPress}
          />
        </SettingsSection>
      </ScrollView>
    </Sheet>
  );
}
