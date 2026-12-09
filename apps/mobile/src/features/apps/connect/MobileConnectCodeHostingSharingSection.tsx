/**
 * [INPUT]: Connected mobile computer list, environment catalog entries, and pull request routing permissions.
 * [OUTPUT]: Icon-free "Cross-computer sharing" card with guidance copy and per-computer GitHub sharing permission menus.
 * [POS]: Rendered inside MobileConnectMoreSettings when at least 2 computers are online.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { PullRequestRoutingPermission } from "@t3tools/client-runtime/connection";
import { msg, useGT, useMessages, type Msg } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { Menu } from "../../../components/ui/Menu";
import { environmentCatalog } from "../../../connection/catalog";
import { useAtomCommand } from "../../../state/use-atom-command";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { ListRowSeparator } from "../settings/ListRowSeparator";
import {
  buildMobileCodeHostingSharingRows,
  type MobileConnectComputer,
} from "./mobileConnect.logic";

interface SharingPermissionOption {
  readonly value: PullRequestRoutingPermission;
  readonly label: string | Msg;
  readonly statusSubtitle: string | Msg;
  readonly menuDescription: string | Msg;
}

const SHARING_PERMISSION_OPTIONS: ReadonlyArray<SharingPermissionOption> = [
  {
    value: "off",
    label: msg({ context: "pull request routing permission" })`Off`,
    statusSubtitle: msg`Not shared`,
    menuDescription: msg`Do not share login with other computers`,
  },
  {
    value: "read",
    label: msg`Read PRs`,
    statusSubtitle: msg`Shares PR data for reading`,
    menuDescription: msg`Share PR data with other enabled computers`,
  },
  {
    value: "read-write",
    label: msg`Read and act`,
    statusSubtitle: msg`Can read and act on PRs`,
    menuDescription: msg`Allow commenting, merging, and other PR actions`,
  },
];

function isPullRequestRoutingPermission(value: string): value is PullRequestRoutingPermission {
  return value === "off" || value === "read" || value === "read-write";
}

export function MobileConnectCodeHostingSharingSection({
  computers,
}: {
  readonly computers: ReadonlyArray<MobileConnectComputer>;
}) {
  const gt = useGT();
  const m = useMessages();
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const permissions = useAtomValue(environmentCatalog.pullRequestRoutingPermissionsValueAtom);
  const update = useAtomCommand(environmentCatalog.setPullRequestRoutingPermission, {
    reportFailure: false,
  });
  const [saving, setSaving] = useState(false);

  const rows = buildMobileCodeHostingSharingRows({
    catalogEntries: catalog.entries,
    catalogReady: catalog.isReady,
    permissions,
    computers,
    saving,
  });

  if (rows.length === 0) return null;

  return (
    <SettingsSection
      title={gt`Cross-computer sharing`}
      footer={gt`Enable on both computers for sharing to take effect. Applies only to this phone.`}
    >
      {/* Guidance header inside card (no master switch, no leading icon) */}
      <View className="gap-0.5 px-4 pt-3.5 pb-3">
        <Text textRole="body" className="font-t3-medium text-foreground">
          {gt`Share code hosting logins`}
        </Text>
        <Text textRole="footnote" className="text-foreground-muted">
          {gt`Once one computer is signed in to GitHub, your other computers can use it too.`}
        </Text>
      </View>

      {/* Direct per-computer permission controls, aligned flush-left at 16px */}
      {rows.map((row) => {
        const currentOption =
          SHARING_PERMISSION_OPTIONS.find((option) => option.value === row.permission) ??
          SHARING_PERMISSION_OPTIONS[0]!;
        const currentLabel = m(currentOption.label);
        const currentSubtitle = m(currentOption.statusSubtitle);
        return (
          <View key={row.environmentId}>
            <ListRowSeparator inset="content" />
            <View className="min-h-15 flex-row items-center justify-between gap-3 px-4 py-3">
              <View className="min-w-0 flex-1 gap-0.5">
                <Text textRole="body" numberOfLines={1} className="font-t3-medium text-foreground">
                  {row.name}
                </Text>
                <Text textRole="caption" numberOfLines={1} className="text-foreground-muted">
                  {currentSubtitle}
                </Text>
              </View>

              <Menu
                shouldOpenOnLongPress={false}
                title={row.name}
                actions={SHARING_PERMISSION_OPTIONS.map((option) => ({
                  id: option.value,
                  title: m(option.label),
                  subtitle: m(option.menuDescription),
                  state: row.permission === option.value ? ("on" as const) : ("off" as const),
                  ...(row.disabled ? { attributes: { disabled: true } } : {}),
                }))}
                onPressAction={({ nativeEvent }) => {
                  const next = nativeEvent.event;
                  if (
                    row.disabled ||
                    !isPullRequestRoutingPermission(next) ||
                    next === row.permission
                  ) {
                    return;
                  }
                  setSaving(true);
                  void update({ environmentId: row.environmentId, permission: next }).then(
                    (result) => {
                      setSaving(false);
                      if (result._tag === "Failure") {
                        Dialog.alert(
                          gt`Could not save code hosting sharing setting`,
                          gt`Try again before leaving this screen.`,
                        );
                      }
                    },
                  );
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`${{ computer: row.name }}, ${{ permission: currentLabel }}`}
                  accessibilityState={{ disabled: row.disabled }}
                  disabled={row.disabled}
                  hitSlop={6}
                  className={
                    row.disabled
                      ? "min-h-8 flex-row items-center gap-1 rounded-full border border-border-subtle bg-card px-2.5 py-1 opacity-45"
                      : "min-h-8 flex-row items-center gap-1 rounded-full border border-border-subtle bg-card px-2.5 py-1 active:opacity-70"
                  }
                >
                  <Text
                    textRole="label"
                    numberOfLines={1}
                    className={
                      row.permission === "off"
                        ? "font-t3-medium text-foreground-muted"
                        : "font-t3-medium text-foreground"
                    }
                  >
                    {currentLabel}
                  </Text>
                  <SymbolView
                    name={{ ios: "chevron.up.chevron.down", android: "keyboard_arrow_down" }}
                    size={12}
                    weight="semibold"
                    tintColorClassName="accent-icon-muted"
                    type="monochrome"
                  />
                </Pressable>
              </Menu>
            </View>
          </View>
        );
      })}
    </SettingsSection>
  );
}
