/**
 * [INPUT]: Selected MobileConnectComputer, update availability, and toggle/rename/update/sign-out handlers.
 * [OUTPUT]: Clean native 24px ListSection Bottom Sheet matching finalized Screen 4 design.
 * [POS]: Presented when tapping a computer in the Mobile Connect tree.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentMachineKind } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text, AppTextInput } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { ThemedSwitch } from "../../../components/ui/ThemedSwitch";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { ListRowSeparator } from "../settings/ListRowSeparator";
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
  const { themeAppearance } = useAppearancePreferences();
  const isDark = themeAppearance === "dark";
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
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View
        className="flex-1 justify-end"
        style={{ backgroundColor: isDark ? "rgba(0,0,0,0.58)" : "rgba(10,10,10,0.34)" }}
      >
        <Pressable className="flex-1" onPress={onClose} accessibilityLabel={gt`Close`} />

        <View
          className="rounded-t-[28px] border-t border-border/50 bg-screen px-[18px] pt-2.5 gap-3.5"
          style={{ paddingBottom: Math.max(insets.bottom, 20) + 6 }}
        >
          {/* Grabber */}
          <View className="h-1 w-9 self-center rounded-full bg-border" />

          {/* Spotless Header */}
          <View className="flex-row items-center gap-3 px-1 py-0.5">
            <View className="size-10 items-center justify-center rounded-xl bg-grouped-card">
              <EnvironmentMachineSymbol
                kind={computer.icon}
                size={20}
                tintColorClassName="accent-foreground"
              />
            </View>
            <View className="min-w-0 flex-1">
              <Text numberOfLines={1} className="text-[17px] font-t3-semibold text-foreground">
                {computer.name}
              </Text>
              <Text numberOfLines={1} className="mt-0.5 text-[12.5px] text-foreground-muted">
                {metaText}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Close`}
              onPress={onClose}
              className="size-[30px] items-center justify-center rounded-full bg-grouped-card active:opacity-70"
            >
              <SymbolView
                name="xmark"
                size={13}
                tintColorClassName="accent-foreground-muted"
                type="monochrome"
              />
            </Pressable>
          </View>

          {/* Card 1: Unified Native 24px ListSection */}
          <View className="overflow-hidden rounded-[24px] border-continuous bg-grouped-card">
            {/* Row 1: Use it from this phone */}
            <View className="min-h-[60px] flex-row items-center gap-3 px-4 py-3">
              <View className="min-w-0 flex-1">
                <Text className="text-[15px] font-t3-medium text-foreground">
                  {gt`Use it from this phone`}
                </Text>
                <Text className="mt-0.5 text-[12.5px] text-foreground-muted">
                  {gt`Connect directly. Turn off to hide from each other.`}
                </Text>
              </View>
              <ThemedSwitch
                accessibilityLabel={gt`Use it from this phone`}
                value={computer.enabled}
                disabled={busy}
                onValueChange={(nextValue) => {
                  setBusy(true);
                  void onToggleUse(computer, nextValue).finally(() => setBusy(false));
                }}
              />
            </View>

            <ListRowSeparator inset="content" />

            {/* Row 2: Rename & Icon */}
            <Pressable
              accessibilityRole="button"
              disabled={busy || !computer.online}
              onPress={handleToggleRename}
              className="min-h-[52px] flex-row items-center justify-between px-4 py-3 active:opacity-70"
            >
              <Text
                className={
                  computer.online
                    ? "text-[15px] text-foreground"
                    : "text-[15px] text-foreground-muted"
                }
              >
                {gt`Rename and icon`}
              </Text>
              <SymbolView
                name={renameOpen ? "chevron.down" : "chevron.right"}
                size={14}
                tintColorClassName="accent-foreground-muted"
                type="monochrome"
              />
            </Pressable>

            {renameOpen ? (
              <View className="gap-2.5 px-4 pb-3.5">
                <View className="flex-row items-center gap-2">
                  <AppTextInput
                    accessibilityLabel={gt`Computer name`}
                    value={draftName}
                    onChangeText={setDraftName}
                    editable={!busy}
                    returnKeyType="done"
                    onSubmitEditing={() => void handleSaveRename()}
                    className="h-9 flex-1 rounded-[9px] border border-border bg-screen px-2.5 text-[13.5px] text-foreground"
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy || draftName.trim().length === 0}
                    onPress={() => void handleSaveRename()}
                    className="h-9 items-center justify-center rounded-[9px] bg-foreground px-3.5 active:opacity-80"
                  >
                    <Text className="text-[13px] font-t3-medium text-screen">{gt`Save`}</Text>
                  </Pressable>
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
                            ? "size-9 items-center justify-center rounded-[9px] bg-foreground"
                            : "size-9 items-center justify-center rounded-[9px] border border-border bg-screen"
                        }
                      >
                        <EnvironmentMachineSymbol
                          kind={iconKind}
                          size={16}
                          tintColorClassName={
                            selected ? "accent-screen" : "accent-foreground-muted"
                          }
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Row 3: Update (only when online and update exists) */}
            {computer.online && updateVersion ? (
              <>
                <ListRowSeparator inset="content" />
                <View className="min-h-[56px] flex-row items-center justify-between gap-3 px-4 py-3">
                  <View className="min-w-0 flex-1">
                    <Text className="text-[15px] text-foreground">
                      {gt`Update to ${{ version: updateVersion }}`}
                    </Text>
                    {computer.version ? (
                      <Text className="mt-0.5 text-[12.5px] text-foreground-muted">
                        {gt`Current version ${{ version: computer.version }}`}
                      </Text>
                    ) : null}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy || updating}
                    onPress={() => void onRunUpdate(computer)}
                    className="h-8 items-center justify-center rounded-full bg-foreground px-4 active:opacity-80"
                  >
                    <Text className="text-[13px] font-t3-medium text-screen">
                      {updating ? gt`Updating…` : gt`Update`}
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : null}
          </View>

          {/* Card 2: Calm 24px Destructive Card (NO pink rectangle!) */}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={handleSignOutPress}
            className="min-h-[52px] items-center justify-center rounded-[24px] border-continuous bg-grouped-card px-4 py-3 active:opacity-75"
          >
            <Text
              className="text-[15px] font-t3-medium"
              style={{ color: isDark ? "#f87171" : "#dc2626" }}
            >
              {gt`Sign it out of my account`}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
