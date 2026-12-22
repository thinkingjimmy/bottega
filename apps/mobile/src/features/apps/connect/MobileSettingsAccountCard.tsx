/**
 * [INPUT]: Clerk auth/user state, mobile computer list, theme appearance, and sky launch assets.
 * [OUTPUT]: Option B subtle diagonal-sky Account Hero Card for the top of Mobile Settings Home.
 * [POS]: Replaces the old 3-row Connections section on SettingsRouteScreen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth, useUser } from "@clerk/expo";
import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { resolveConnectAccountIdentity } from "@t3tools/shared/bottega/connect";
import { BOTTEGA_MARK_PATH, BOTTEGA_MARK_VIEWBOX } from "@t3tools/shared/bottega/mark";
import { useGT } from "gt-react-native";
import { use, useMemo } from "react";
import { Image, Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { environmentCatalog } from "../../../connection/catalog";
import { IOS_SETTINGS_GROUP_RADIUS } from "../settings/iosSettingsStyle";
import { useEnvironments } from "../../../state/environments";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { SettingsSidebarContext } from "../../settings/components/SettingsSection";
import { openSettings } from "../../settings/settings-navigation";
import { MobileAccountAvatar } from "./MobileAccountAvatar";
import { cachedCloudAccountAtom } from "./cachedCloudAccount";
import { buildMobileComputerList, onlineComputerNames } from "./mobileConnect.logic";

const SKY_LIGHT = require("../../../../assets/android-launch/sky-light.png");
const SKY_DARK = require("../../../../assets/android-launch/sky-dark.png");

export function MobileSettingsAccountCard() {
  if (!hasCloudPublicConfig()) {
    return <SignedOutAccountCard disabled />;
  }
  return <ConfiguredMobileSettingsAccountCard />;
}

function ConfiguredMobileSettingsAccountCard() {
  const gt = useGT();
  const navigation = useNavigation();
  const sidebar = use(SettingsSidebarContext);
  const { themeAppearance } = useAppearancePreferences();
  const isDark = themeAppearance === "dark";
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const { user } = useUser();
  const cachedAccount = useAtomValue(cachedCloudAccountAtom);
  const { environments } = useEnvironments();
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  const removedIds = useAtomValue(environmentCatalog.removedIdsValueAtom);

  const computers = useMemo(
    () =>
      buildMobileComputerList({
        environments,
        discoveredEnvironments: discovery.environments,
        listedAt: discovery.listed ? discovery.listedAt : undefined,
        removedEnvironmentIds: removedIds,
      }),
    [discovery.environments, discovery.listed, discovery.listedAt, environments, removedIds],
  );

  const optimisticSignedIn = !isLoaded && cachedAccount !== null;
  if (!optimisticSignedIn && (!isLoaded || !isSignedIn)) {
    return (
      <SignedOutAccountCard
        disabled={!isLoaded}
        onPress={() => navigation.navigate("SettingsAuth")}
      />
    );
  }

  const identity =
    user !== null && user !== undefined
      ? resolveConnectAccountIdentity(user)
      : (cachedAccount ?? resolveConnectAccountIdentity(user));
  const displayName = identity.displayName ?? gt`Bottega account`;
  const onlineNames = onlineComputerNames(computers);
  const connectingStatus = computers.some((computer) => computer.status === "reconnecting")
    ? "reconnecting"
    : computers.some((computer) => computer.status === "connecting")
      ? "connecting"
      : null;
  const summaryText =
    onlineNames.length > 0
      ? gt`${{ names: onlineNames.slice(0, 2).join(" · ") }} online`
      : connectingStatus === "reconnecting"
        ? gt`Reconnecting…`
        : connectingStatus === "connecting"
          ? gt`Connecting…`
          : computers.some((computer) => computer.status === "remoteControlPaused")
            ? gt({ context: "connection status" })`Remote control paused`
            : computers.length > 0
              ? gt`No computers online`
              : gt`Ready to connect`;

  const cardRadius = IOS_SETTINGS_GROUP_RADIUS;
  const inSidebar = sidebar !== null;
  const selectedInSidebar = sidebar?.selected === "SettingsEnvironments";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt`Connect, ${{ email: displayName }}`}
      accessibilityState={inSidebar ? { selected: selectedInSidebar } : undefined}
      onPress={() => openSettings(navigation, "SettingsEnvironments")}
      style={{ borderRadius: cardRadius }}
      className={cn(
        "relative overflow-hidden border-continuous p-4 active:opacity-80",
        inSidebar
          ? selectedInSidebar
            ? "border-[1.5px] border-foreground bg-thread-selected"
            : "border border-border-subtle bg-grouped-card"
          : "bg-grouped-card",
      )}
    >
      <Image
        source={isDark ? SKY_DARK : SKY_LIGHT}
        resizeMode="cover"
        pointerEvents="none"
        style={{
          position: "absolute",
          top: -12,
          right: -16,
          width: 210,
          height: 140,
          opacity: isDark ? 0.34 : 0.36,
        }}
      />
      <View className="flex-row items-center gap-3">
        <MobileAccountAvatar
          avatarUrl={identity.avatarUrl}
          initial={identity.initial}
          size={44}
          fontSize={17}
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text textRole="body" numberOfLines={1} className="font-t3-semibold text-foreground">
            {displayName}
          </Text>
          <View className="flex-row items-center gap-1.5">
            {onlineNames.length > 0 ? (
              <View
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: isDark ? "#00d492" : "#009966",
                }}
              />
            ) : connectingStatus !== null ? (
              <View className="h-2.5 w-2.5 items-center justify-center rounded-full bg-warning-border">
                <View className="h-1.5 w-1.5 rounded-full bg-warning-foreground" />
              </View>
            ) : null}
            <Text
              textRole="footnote"
              numberOfLines={1}
              className={
                onlineNames.length === 0 && connectingStatus !== null
                  ? "text-warning-foreground"
                  : "text-foreground-muted"
              }
            >
              {summaryText}
            </Text>
          </View>
        </View>
        {inSidebar ? null : (
          <SymbolView
            name="chevron.right"
            size={16}
            tintColorClassName="accent-chevron"
            type="monochrome"
            weight="semibold"
          />
        )}
      </View>
    </Pressable>
  );
}

function SignedOutAccountCard({
  disabled = false,
  onPress,
}: {
  readonly disabled?: boolean;
  readonly onPress?: () => void;
}) {
  const gt = useGT();
  const sidebar = use(SettingsSidebarContext);
  const { themeAppearance } = useAppearancePreferences();
  const isDark = themeAppearance === "dark";

  const cardRadius = IOS_SETTINGS_GROUP_RADIUS;
  const inSidebar = sidebar !== null;
  const selectedInSidebar = sidebar?.selected === "SettingsAuth";

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || !onPress}
      onPress={onPress}
      style={{ borderRadius: cardRadius }}
      className={cn(
        "relative overflow-hidden border-continuous p-4 active:opacity-80",
        inSidebar
          ? selectedInSidebar
            ? "border-[1.5px] border-foreground bg-thread-selected"
            : "border border-border-subtle bg-grouped-card"
          : "bg-grouped-card",
      )}
    >
      <Image
        source={isDark ? SKY_DARK : SKY_LIGHT}
        resizeMode="cover"
        pointerEvents="none"
        style={{
          position: "absolute",
          top: -12,
          right: -16,
          width: 210,
          height: 140,
          opacity: isDark ? 0.34 : 0.36,
        }}
      />
      <View className="flex-row items-center gap-3">
        <View className="size-11 items-center justify-center rounded-2xl bg-foreground">
          <Svg width={20} height={24} viewBox={BOTTEGA_MARK_VIEWBOX}>
            <Path d={BOTTEGA_MARK_PATH} fill={isDark ? "#0a0a0a" : "#ffffff"} />
          </Svg>
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text textRole="body" numberOfLines={1} className="font-t3-semibold text-foreground">
            {gt`Sign in to Bottega`}
          </Text>
          <Text textRole="footnote" numberOfLines={1} className="text-foreground-muted">
            {gt`Use your computers from this phone`}
          </Text>
        </View>
        {onPress && !inSidebar ? (
          <SymbolView
            name="chevron.right"
            size={16}
            tintColorClassName="accent-chevron"
            type="monochrome"
            weight="semibold"
          />
        ) : null}
      </View>
    </Pressable>
  );
}
