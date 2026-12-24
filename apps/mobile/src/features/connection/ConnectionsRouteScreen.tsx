// bottega: Apply the shared feature policy to mobile entry points.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT } from "gt-react-native";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";

import { useNavigation } from "@react-navigation/native";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { Fragment, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { useRemoteConnections } from "../../state/use-remote-environment-registry";
// bottega: Route legacy Connections sheet to unified Connect when environments-page is hidden.
import { MobileConnectRouteScreen } from "../apps/connect/MobileConnectRouteScreen";
import { LocalEnvironmentList } from "./LocalEnvironmentList";
import { PullRequestRoutingSettings } from "./PullRequestRoutingSettings";
import { LinkedEnvironmentsSection } from "./LinkedEnvironmentsSection";
import { LinkSeveralEnvironmentsAction } from "./LinkSeveralEnvironments";

export function ConnectionsRouteScreen() {
  // bottega: Delegate to the unified account-based Connect screen.
  if (isHidden("environments-page")) {
    return <MobileConnectRouteScreen />;
  }
  return <LegacyConnectionsRouteScreen />;
}

function LegacyConnectionsRouteScreen() {
  const gt = useGT();
  const {
    connectedEnvironments,
    onReconnectEnvironment,
    onRemoveEnvironmentPress,
    onSetEnvironmentEnabled,
    onUpdateEnvironment,
  } = useRemoteConnections();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [expandedId, setExpandedId] = useState<EnvironmentId | null>(null);
  const handleToggle = (environmentId: EnvironmentId) => {
    setExpandedId((prev) => (prev === environmentId ? null : environmentId));
  };

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <AppBar
        title={gt`Environments`}
        onClose={() => navigation.goBack()}
        closeAccessibilityLabel={gt`Close environments`}
        actions={[
          {
            accessibilityLabel: gt`Add environment`,
            icon: "plus",
            onPress: () => navigation.navigate("ConnectionsNew"),
          },
        ]}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 18,
          paddingHorizontal: 20,
          paddingTop: 16,
        }}
      >
        <LocalEnvironmentList
          environments={connectedEnvironments}
          expandedId={expandedId}
          onToggle={handleToggle}
          onReconnect={onReconnectEnvironment}
          onRemove={onRemoveEnvironmentPress}
          onSetEnabled={onSetEnvironmentEnabled}
          onUpdate={onUpdateEnvironment}
        />
        {!isHidden("linked-environments") &&
          connectedEnvironments
            .filter((environment) => environment.connectionState === "connected")
            .map((environment) => (
              <Fragment key={environment.environmentId}>
                <LinkedEnvironmentsSection
                  environmentId={environment.environmentId}
                  environmentLabel={environment.environmentLabel}
                />
                <LinkSeveralEnvironmentsAction
                  environmentId={environment.environmentId}
                  environmentLabel={environment.environmentLabel}
                />
              </Fragment>
            ))}
        {!isHidden("pull-requests") ? <PullRequestRoutingSettings /> : null}
      </ScrollView>
    </View>
  );
}
