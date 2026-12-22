/**
 * [INPUT]: Resolved relocated match (Scene 1) or unconfirmed/unauthorized location state (Scene 3), loading state, and action callbacks.
 * [OUTPUT]: Real iOS/Android status views mirroring `FirstEnvironmentStatus` (`isCalmOffline`): left-aligned HeadingBlock, 20px borderless `SettingsSection` grouped card, and full-width bottom action buttons (primary >= 48px, secondary >= 44px).
 * [POS]: Rendered inside `AppRouteScreen` when a moved project is precisely located on another computer or cannot be confirmed without guessing.
 * [PROTOCOL]: Update this header when making changes.
 */

import { part, plural, useGT } from "gt-react-native";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { cn } from "../../../lib/cn";
import { SettingsSection } from "../../settings/components/SettingsSection";
import type { MobileMovedTargetMatch, MobileMovedTargetUnconfirmed } from "./resolveMovedTarget";

function StatusActionButton(props: {
  readonly label: string;
  readonly tone: "primary" | "secondary";
  readonly loading?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
  readonly testID?: string | undefined;
}) {
  if (Platform.OS === "android") {
    return (
      <Button
        fullWidth
        tone={props.tone === "primary" ? "primary" : "text"}
        label={props.label}
        loading={props.loading}
        disabled={props.disabled}
        onPress={props.onPress}
      />
    );
  }

  const disabled = Boolean(props.disabled || props.loading);
  const isPrimary = props.tone === "primary";
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled, busy: Boolean(props.loading) }}
      disabled={disabled}
      onPress={props.onPress}
      className={cn(
        "w-full flex-row items-center justify-center gap-2 rounded-full px-6 active:opacity-75",
        isPrimary ? "min-h-[48px]" : "min-h-[44px]",
        isPrimary ? (disabled ? "bg-subtle-strong" : "bg-primary") : "bg-transparent",
        props.disabled && "opacity-50",
      )}
    >
      {props.loading ? <AppActivityIndicator colorClassName="accent-foreground-muted" /> : null}
      <Text
        className={cn(
          "min-w-0 shrink text-center text-[15px] font-t3-medium",
          isPrimary
            ? disabled
              ? "text-foreground-muted"
              : "text-primary-foreground"
            : disabled
              ? "text-foreground-muted"
              : "text-foreground",
        )}
      >
        {props.label}
      </Text>
    </Pressable>
  );
}

export function MobileProjectMoveStatusView(props: {
  readonly resolution: MobileMovedTargetMatch | MobileMovedTargetUnconfirmed;
  readonly checking?: boolean | undefined;
  readonly opening?: boolean | undefined;
  readonly onOpenTarget?: (() => void) | undefined;
  readonly onChooseAnotherTable?: (() => void) | undefined;
  readonly onOpenConnect?: (() => void) | undefined;
  readonly onCheckAgain?: (() => void) | undefined;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { resolution } = props;

  if (resolution.kind === "matched") {
    const headingProjectLabel =
      resolution.sourceProjectTitle || resolution.targetProjectTitle || gt`This project`;
    const targetProjectLabel = resolution.targetProjectTitle || headingProjectLabel;
    const title = gt`"${{ project: headingProjectLabel }}" moved to ${{ target: resolution.targetEnvironmentLabel }}`;
    const detail =
      resolution.entryKind === "base_table"
        ? gt`Located your original table from ${{ source: resolution.sourceLabel }} on ${{ target: resolution.targetEnvironmentLabel }} so you can continue right where you left off.`
        : resolution.entryKind === "app"
          ? gt`Located your App from ${{ source: resolution.sourceLabel }} on ${{ target: resolution.targetEnvironmentLabel }} so you can continue right where you left off.`
          : gt`Located your project from ${{ source: resolution.sourceLabel }} on ${{ target: resolution.targetEnvironmentLabel }} so you can continue right where you left off.`;

    const rowCountText =
      typeof resolution.tableRowCount === "number"
        ? gt`${plural(
            { count: resolution.tableRowCount },
            {
              one: part`${{ count: resolution.tableRowCount }} row`,
              other: part`${{ count: resolution.tableRowCount }} rows`,
            },
          )}`
        : null;

    const tableDescription =
      resolution.previousTableName && rowCountText
        ? gt`Previously "${{ previous: resolution.previousTableName }}" · ${{ rows: rowCountText }}`
        : resolution.previousTableName
          ? gt`Previously "${{ previous: resolution.previousTableName }}"`
          : (rowCountText ?? gt`Original table`);

    return (
      <ScrollView
        testID="project-move-relocated-view"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: 24,
          paddingTop: 14,
          paddingBottom: Math.max(insets.bottom, 16) + 12,
        }}
      >
        <View className="gap-2">
          <Text
            accessibilityRole="header"
            className="text-[24px] leading-[31px] font-t3-bold tracking-tight text-foreground"
          >
            {title}
          </Text>
          <Text className="text-[14.5px] leading-[22px] text-foreground-muted">{detail}</Text>
        </View>

        <View className="mt-5">
          <SettingsSection>
            <ListRowLayout
              leading={
                <EnvironmentMachineSymbol
                  kind={resolution.targetMachine}
                  size={22}
                  tintColorClassName="accent-icon"
                />
              }
              label={resolution.targetEnvironmentLabel}
              description={gt`${{ project: targetProjectLabel }} · Online`}
            />
            {resolution.entryKind === "base_table" && resolution.tableName ? (
              <ListRowLayout
                separated
                icon="tablecells"
                label={resolution.tableName}
                description={tableDescription}
              />
            ) : resolution.entryKind === "app" ? (
              <ListRowLayout
                separated
                icon="macwindow"
                label={resolution.appName ?? resolution.appId}
                description={gt`App`}
              />
            ) : null}
          </SettingsSection>
        </View>

        <View className="mt-auto gap-2 pt-5">
          <StatusActionButton
            testID="project-move-open-target-button"
            tone="primary"
            label={gt`Open on ${{ target: resolution.targetEnvironmentLabel }}`}
            loading={Boolean(props.opening || props.checking)}
            disabled={Boolean(props.checking || props.opening)}
            onPress={() => props.onOpenTarget?.()}
          />
          {resolution.entryKind === "base_table" && props.onChooseAnotherTable ? (
            <StatusActionButton
              testID="project-move-choose-table-button"
              tone="secondary"
              label={gt`Choose another table`}
              disabled={Boolean(props.checking || props.opening)}
              onPress={props.onChooseAnotherTable}
            />
          ) : null}
        </View>
      </ScrollView>
    );
  }

  // Scene 3: Unconfirmed / disconnected / unauthorized target (Artboard 11)
  const projectLabel = resolution.projectTitle || gt`This project`;
  const title = resolution.projectTitle
    ? gt`Can’t confirm where "${{ project: projectLabel }}" is`
    : gt`Can’t confirm this project’s location`;

  const detail =
    resolution.reason === "target_disconnected" && resolution.knownTargetLabel
      ? gt`You turned off the connection to ${{ target: resolution.knownTargetLabel }}. Reconnect manually in Connect settings first.`
      : resolution.reason === "target_unauthorized" && resolution.knownTargetLabel
        ? gt`This phone doesn’t have permission to open ${{ target: resolution.knownTargetLabel }} directly. Check access in Connect settings.`
        : resolution.reason === "target_unreachable" && resolution.knownTargetLabel
          ? gt`${{ target: resolution.knownTargetLabel }} is currently offline. Turn it on and check again, or open Connect settings.`
          : gt`${{ source: resolution.sourceLabel }} is offline and this phone hasn’t received a move notice. If you moved it, connect to that computer manually first.`;

  const statusMeta = resolution.projectTitle
    ? gt`${{ project: projectLabel }} · Offline`
    : gt`Offline`;

  return (
    <ScrollView
      testID="project-move-unconfirmed-view"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        flexGrow: 1,
        paddingHorizontal: 24,
        paddingTop: 14,
        paddingBottom: Math.max(insets.bottom, 16) + 12,
      }}
    >
      <View className="gap-2">
        <Text
          accessibilityRole="header"
          className="text-[24px] leading-[31px] font-t3-bold tracking-tight text-foreground"
        >
          {title}
        </Text>
        <Text className="text-[14.5px] leading-[22px] text-foreground-muted">{detail}</Text>
      </View>

      <View className="mt-5">
        <SettingsSection>
          <ListRowLayout
            leading={
              <EnvironmentMachineSymbol
                kind={resolution.sourceMachine}
                size={22}
                tintColorClassName="accent-icon"
              />
            }
            label={resolution.sourceLabel}
            description={statusMeta}
          />
          {resolution.knownTargetLabel ? (
            <ListRowLayout
              separated
              leading={
                <SymbolView
                  name="lock"
                  size={20}
                  tintColorClassName="accent-icon-muted"
                  type="monochrome"
                />
              }
              label={resolution.knownTargetLabel}
              description={
                resolution.reason === "target_disconnected"
                  ? gt`Disconnected`
                  : resolution.reason === "target_unauthorized"
                    ? gt`Access required`
                    : gt`Offline`
              }
            />
          ) : null}
          <View className="px-4 pb-3.5">
            <Text textRole="footnote" className="leading-5 text-foreground-muted">
              {gt`Bottega never guesses by project name or reconnects a computer you manually turned off.`}
            </Text>
          </View>
        </SettingsSection>
      </View>

      <View className="mt-auto gap-2 pt-5">
        <StatusActionButton
          testID="project-move-open-connect-button"
          tone="primary"
          label={gt`Open Connect settings`}
          onPress={() => props.onOpenConnect?.()}
        />
        <StatusActionButton
          testID="project-move-check-again-button"
          tone="secondary"
          label={props.checking ? gt`Checking…` : gt`Check again`}
          loading={props.checking}
          onPress={() => props.onCheckAgain?.()}
        />
      </View>
    </ScrollView>
  );
}
