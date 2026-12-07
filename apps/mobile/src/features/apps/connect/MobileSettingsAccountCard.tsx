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
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useMemo } from "react";
import { Image, Platform, Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { MOBILE_SHAPE } from "../../../lib/designTokens";
import { useEnvironments } from "../../../state/environments";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { MobileAccountAvatar } from "./MobileAccountAvatar";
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
  const { themeAppearance } = useAppearancePreferences();
  const isDark = themeAppearance === "dark";
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const { user } = useUser();
  const { environments } = useEnvironments();
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  const preferencesResult = useAtomValue(mobilePreferencesAtom);

  const disconnectedIds = AsyncResult.isSuccess(preferencesResult)
    ? (preferencesResult.value.disconnectedConnectEnvironmentIds ?? [])
    : [];

  const computers = useMemo(
    () =>
      buildMobileComputerList({
        environments,
        discoveredEnvironments: discovery.environments,
        disconnectedEnvironmentIds: disconnectedIds,
      }),
    [disconnectedIds, discovery.environments, environments],
  );

  if (!isLoaded || !isSignedIn) {
    return (
      <SignedOutAccountCard
        disabled={!isLoaded}
        onPress={() => navigation.navigate("SettingsAuth")}
      />
    );
  }

  const identity = resolveConnectAccountIdentity(user);
  const displayName = identity.displayName ?? gt`Bottega account`;
  const onlineNames = onlineComputerNames(computers);
  const summaryText =
    onlineNames.length > 0
      ? gt`${{ names: onlineNames.slice(0, 2).join(" · ") }} online`
      : computers.length > 0
        ? gt`No computers online`
        : gt`Ready to connect`;

  const cardRadius =
    Platform.OS === "android" ? MOBILE_SHAPE.workspacePanel : MOBILE_SHAPE.group.ios;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt`Connect, ${{ email: displayName }}`}
      onPress={() => navigation.navigate("SettingsEnvironments")}
      style={{ borderRadius: cardRadius }}
      className="relative overflow-hidden border-continuous bg-grouped-card p-4 active:opacity-80"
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
            ) : null}
            <Text textRole="footnote" numberOfLines={1} className="text-foreground-muted">
              {summaryText}
            </Text>
          </View>
        </View>
        <SymbolView
          name="chevron.right"
          size={16}
          tintColorClassName="accent-chevron"
          type="monochrome"
          weight="semibold"
        />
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
  const { themeAppearance } = useAppearancePreferences();
  const isDark = themeAppearance === "dark";

  const cardRadius =
    Platform.OS === "android" ? MOBILE_SHAPE.workspacePanel : MOBILE_SHAPE.group.ios;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || !onPress}
      onPress={onPress}
      style={{ borderRadius: cardRadius }}
      className="relative overflow-hidden border-continuous bg-grouped-card p-4 active:opacity-80"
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
        {onPress ? (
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
