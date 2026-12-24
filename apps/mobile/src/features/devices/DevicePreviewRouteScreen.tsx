import { SheetCloseButton } from "../../components/ui/SheetHeader";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import {
  deviceToolVersionLabels,
  deviceToolUpdateOwnership,
  deviceToolUpdatePolicy,
} from "@t3tools/client-runtime/state/device";
import { useIsFocused, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import { useMessages, msg, T, useGT } from "gt-react-native";
import { useEffect, useRef, useState, type RefObject } from "react";
import * as Haptics from "expo-haptics";
import { Accelerometer } from "expo-sensors";
import { Pressable, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { ControlPill } from "../../components/ui/ControlPill";
import { Menu } from "../../components/ui/Menu";
import { GlassSurface } from "../../components/ui/GlassSurface";
import {
  findAppBarMenuItem,
  menuActionsFromAppBarItems,
} from "../../components/ui/menuActionItems";
import { AppBar } from "../../components/ui/AppBar";

import { useBarOverlap } from "../../components/ui/useBarInset";
import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import { useAppForeground } from "../../lib/appState";
import { useHardwareBack } from "../../lib/backHandler";
import { deriveBottomControlInsets } from "../../lib/reserved-regions";
import { useNativeColumnLayoutMetrics } from "../../native/native-layout-metrics";
import { uuidv4 } from "../../lib/uuid";
import { deviceEnvironment, useDeviceHubAccess } from "../../state/device";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { DeviceStreamWebView, type DeviceStreamRef } from "./DeviceStreamWebView";
import {
  selectedThreadDevicePreview,
  threadDevicePreviews,
  type ThreadDevicePreview,
} from "./threadDevicePreviews";
import { createShakeDetector } from "./shakeDetector";
// bottega: Phone 1-tap quick switcher and adaptive wide-screen dual preview helpers.
import { BottegaMobileDeviceSwitcher } from "../apps/devices/BottegaMobileDeviceSwitcher";
import {
  canShowMobileDualPreview,
  nextMobileSecondaryPreviewKey,
  resolveMobileDualPreviews,
} from "../apps/devices/devicePreviewLayout.logic";
import { useReportInspectorSelection } from "../apps/workspace/inspector/inspectorLiveSelection";

const OVERLAY_ENTERING = FadeIn.duration(160).reduceMotion(ReduceMotion.System);
const OVERLAY_EXITING = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

type DevicePreviewRouteScreenProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly threadId: string;
  readonly deviceKey?: string;
}>;

export function DevicePreviewRouteScreen({ route }: DevicePreviewRouteScreenProps) {
  const navigation = useNavigation();
  const onClose = () => navigation.goBack();
  const { environmentId, threadId } = route.params;
  const isBlankLink = environmentId.trim().length === 0 || threadId.trim().length === 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pops a deep-linked route with a blank environment or thread off the navigator
  useEffect(() => {
    if (isBlankLink) onClose();
  }, [isBlankLink, onClose]);
  if (isBlankLink) return null;
  return (
    <DevicePreviewScreen
      environmentId={EnvironmentId.make(environmentId)}
      threadId={ThreadId.make(threadId)}
      initialDeviceKey={route.params.deviceKey}
      onClose={onClose}
    />
  );
}

export function DevicePreviewScreen({
  environmentId,
  threadId,
  onClose,
  onMaximize,
  initialDeviceKey,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly onClose: () => void;
  readonly onMaximize?: (deviceKey: string | null) => void;
  readonly initialDeviceKey?: string;
}) {
  const m = useMessages();
  const embedded = onMaximize !== undefined;
  const insets = useSafeAreaInsets();
  // In a pane the stream sits below the pane's bar, which content otherwise slides under.
  const barOverlap = useBarOverlap();
  // NativeColumnContent already insets the sides, so only a book fold moves the hidden-controls pill.
  const handleBounds = deriveBottomControlInsets(useNativeColumnLayoutMetrics());
  const { themeVariables } = useAppearancePreferences();
  const focused = useIsFocused();
  const foreground = useAppForeground();
  const [selectedKey, setSelectedKey] = useState<string | null>(initialDeviceKey ?? null);
  // bottega: Quick switcher card, dual-screen toggle for wide screens, and active focus slot.
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [secondaryKey, setSecondaryKey] = useState<string | null>(null);
  const [dualEnabled, setDualEnabled] = useState(true);
  const [focusedSlot, setFocusedSlot] = useState<"primary" | "secondary">("primary");
  const [stoppingKeys, setStoppingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const { width: windowWidth } = useWindowDimensions();
  const [inputConnected, setInputConnected] = useState(false);
  const [secondaryInputConnected, setSecondaryInputConnected] = useState(false);
  const gt = useGT();
  const [streamAttempt, setStreamAttempt] = useState(0);
  const [shuttingDown, setShuttingDown] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const retryHost = useAtomCommand(deviceEnvironment.list);
  const shutdown = useAtomCommand(deviceEnvironment.shutdown, { reportFailure: false });
  const streamRef = useRef<DeviceStreamRef>(null);
  const secondaryStreamRef = useRef<DeviceStreamRef>(null);
  const state = useEnvironmentQuery(deviceEnvironment.state({ environmentId, input: {} }));
  const previews = threadDevicePreviews(state.data, threadId);
  const canUseDual = canShowMobileDualPreview({
    embedded,
    windowWidth,
    previewCount: previews.length,
  });
  const dualActive = canUseDual && dualEnabled;
  const dualPair = resolveMobileDualPreviews(previews, selectedKey, secondaryKey);
  const primaryPreview = dualActive
    ? dualPair.primary
    : selectedThreadDevicePreview(previews, selectedKey);
  const secondaryPreview = dualActive ? dualPair.secondary : null;
  const effectiveFocusedSlot = dualActive && secondaryPreview ? focusedSlot : "primary";
  const preview =
    effectiveFocusedSlot === "secondary" && secondaryPreview ? secondaryPreview : primaryPreview;
  // bottega: Keep the active device key in sync for third-column collapse handoff.
  useReportInspectorSelection(
    embedded ? { kind: "device", environmentId, threadId, value: preview?.key ?? null } : null,
  );
  const activeStreamRef =
    effectiveFocusedSlot === "secondary" && secondaryPreview ? secondaryStreamRef : streamRef;
  const activeInputConnected =
    effectiveFocusedSlot === "secondary" && secondaryPreview
      ? secondaryInputConnected
      : inputConnected;
  const onInputConnected = async (connected: boolean) => {
    setInputConnected(connected);
    if (!connected) setControlsVisible(true);
  };
  const onSecondaryInputConnected = async (connected: boolean) => {
    setSecondaryInputConnected(connected);
    if (!connected) setControlsVisible(true);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the focused route through the navigator once the thread has no device previews
  useEffect(() => {
    if (focused && state.data !== null && previews.length === 0) onClose();
  }, [focused, state.data, previews.length, onClose]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the Accelerometer while focused to toggle controls on a shake
  useEffect(() => {
    if (!focused || !foreground || embedded) return;
    const shaken = createShakeDetector();
    Accelerometer.setUpdateInterval(50);
    const subscription = Accelerometer.addListener((sample) => {
      if (!shaken({ ...sample, timestamp: sample.timestamp * 1000 })) return;
      void Haptics.selectionAsync();
      setControlsVisible((visible) => !visible);
    });
    return () => subscription.remove();
  }, [focused, foreground, embedded]);
  useHardwareBack(!controlsVisible, () => {
    setControlsVisible(true);
    return true;
  });

  const shutDownPreview = async (target: ThreadDevicePreview | null) => {
    if (!target || shuttingDown || stoppingKeys.has(target.key)) return;
    setShuttingDown(true);
    setStoppingKeys((current) => new Set([...current, target.key]));
    const result = await shutdown({
      environmentId,
      input: {
        hostId: target.session.hostId,
        deviceId: target.session.deviceId,
        platform: target.session.platform,
      },
    }).finally(() => {
      setShuttingDown(false);
      setStoppingKeys((current) => {
        const next = new Set(current);
        next.delete(target.key);
        return next;
      });
    });
    if (result._tag === "Failure") {
      Dialog.alert(m(msg("Could not shut down device")), String(Cause.squash(result.cause)));
    }
  };
  const shutDownDevice = () => shutDownPreview(preview);

  const controls: AppBarMenuItem[] = [
    ...(state.data?.hosts
      .filter(
        (host) =>
          state.data?.supportsHostRetry && state.data.hostStatuses[host.id]?.status === "failed",
      )
      .map((host) => ({
        id: `retry-${host.id}`,
        title: gt`Retry ${{ host: host.label }}`,
        icon: "arrow.clockwise" as const,
        onPress: () => {
          void retryHost({ environmentId, input: { retryHostId: host.id } });
        },
      })) ?? []),
    ...(state.data?.supportsToolInspection
      ? [
          {
            id: "check-device-tools",
            title: gt`Check device tool versions`,
            icon: "arrow.clockwise" as const,
            onPress: () => {
              void retryHost({ environmentId, input: { inspectOnly: true } });
            },
          },
        ]
      : []),
    {
      id: "device-tools",
      title: gt`Device tool versions`,
      icon: "info.circle",
      onPress: () =>
        Dialog.alert(
          m(msg("Device tool versions")),
          m(deviceToolUpdateOwnership) +
            "\n\n" +
            deviceToolUpdatePolicy(
              state.data?.hosts.find((host) => host.id === preview?.session.hostId)?.tools,
              m,
            ) +
            "\n\n" +
            deviceToolVersionLabels(
              state.data?.hosts.find((host) => host.id === preview?.session.hostId)?.tools,
              m,
            ).join("\n") +
            "\n" +
            (state.data?.hosts.find((host) => host.id === preview?.session.hostId)
              ?.toolInspectionError ??
              state.data?.hostStatuses[preview?.session.hostId ?? ""]?.detail ??
              ""),
        ),
    },
    {
      id: "reload",
      title: gt`Reload stream`,
      icon: "arrow.clockwise" as const,
      disabled: !preview || shuttingDown,
      onPress: () => {
        setInputConnected(false);
        setSecondaryInputConnected(false);
        setStreamAttempt((attempt) => attempt + 1);
      },
    },
    ...(preview?.session.platform === "android"
      ? [
          {
            id: "back",
            title: gt({ context: "Android back button" })`Back`,
            icon: "arrow.left",
            disabled: !activeInputConnected,
            onPress: () => activeStreamRef.current?.back(),
          },
        ]
      : []),
    {
      id: "app-switcher",
      title: gt`App switcher`,
      icon: "square.on.square",
      disabled: !activeInputConnected,
      onPress: () => activeStreamRef.current?.appSwitcher(),
    },
    ...(preview?.session.platform === "ios"
      ? [
          {
            id: "rotate",
            title: gt`Rotate device`,
            icon: "arrow.clockwise" as const,
            disabled: !activeInputConnected,
            onPress: () => activeStreamRef.current?.rotate(),
          },
        ]
      : []),
    {
      id: "shutdown",
      title: shuttingDown ? gt`Shutting down…` : gt`Shut down device`,
      icon: "power",
      disabled: !preview || shuttingDown,
      onPress: () => void shutDownDevice(),
    },
  ];
  const pressHome = () => activeStreamRef.current?.home();
  const activePreviewIndex = primaryPreview
    ? Math.max(
        0,
        previews.findIndex((entry) => entry.key === primaryPreview.key),
      )
    : 0;
  const menuItems: AppBarMenuItem[] = [
    ...(previews.length > 1
      ? [
          {
            id: "devices",
            title: gt({ context: "device list heading" })`Devices`,
            inline: true,
            items: previews.map((device) => ({
              id: device.key,
              title: device.name,
              subtitle: device.description,
              selected: device.key === preview?.key,
              onPress: () => setSelectedKey(device.key),
            })),
          },
        ]
      : []),
    ...controls,
  ];
  return (
    <View className="flex-1" style={{ backgroundColor: themeVariables["--color-sheet-solid"] }}>
      {embedded ? (
        <>
          <AppBar
            title={preview?.name ?? gt({ context: "screen title" })`Devices`}
            // bottega: Place inspector maximize in the first left slot opposite the far-right close button.
            leadingAction={{
              accessibilityLabel: gt`Maximize device`,
              icon: "arrow.up.left.and.arrow.down.right",
              onPress: () => onMaximize(preview?.key ?? null),
            }}
            actions={[
              {
                accessibilityLabel: gt({ context: "device home button" })`Home`,
                icon: "house",
                disabled: !inputConnected,
                onPress: pressHome,
              },
            ]}
            menus={[{ title: gt`Device options`, icon: "ellipsis", items: menuItems }]}
          />
          <View style={{ height: barOverlap }} />
        </>
      ) : null}
      {primaryPreview && focused && foreground ? (
        dualActive && secondaryPreview ? (
          /* bottega: Wide iPad/foldable fullscreen dual-device stage with tap-to-focus. */
          <View className="flex-1 flex-row gap-4 px-4 pb-6 pt-20">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={primaryPreview.name}
              onPress={() => setFocusedSlot("primary")}
              className={`min-w-0 flex-1 overflow-hidden rounded-3xl border ${
                effectiveFocusedSlot === "primary" ? "border-2 border-foreground" : "border-border"
              }`}
            >
              <OpenDevicePreview
                key={`${primaryPreview.key}:${streamAttempt}`}
                environmentId={environmentId}
                preview={primaryPreview}
                streamRef={streamRef}
                onInputConnected={onInputConnected}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={secondaryPreview.name}
              onPress={() => setFocusedSlot("secondary")}
              className={`min-w-0 flex-1 overflow-hidden rounded-3xl border ${
                effectiveFocusedSlot === "secondary"
                  ? "border-2 border-foreground"
                  : "border-border"
              }`}
            >
              <OpenDevicePreview
                key={`${secondaryPreview.key}:${streamAttempt}`}
                environmentId={environmentId}
                preview={secondaryPreview}
                streamRef={secondaryStreamRef}
                onInputConnected={onSecondaryInputConnected}
              />
            </Pressable>
          </View>
        ) : (
          <OpenDevicePreview
            key={`${primaryPreview.key}:${streamAttempt}`}
            environmentId={environmentId}
            preview={primaryPreview}
            streamRef={streamRef}
            onInputConnected={onInputConnected}
          />
        )
      ) : (
        <View className="flex-1 items-center justify-center gap-4 px-6">
          {state.error ? (
            <>
              <AppText selectable className="text-center text-sm text-foreground-muted">
                {state.error}
              </AppText>
              <View className="items-center">
                <Button label={gt`Retry`} tone="secondary" onPress={state.refresh} />
              </View>
            </>
          ) : focused && foreground ? (
            <AppActivityIndicator color={themeVariables["--color-icon"]} />
          ) : null}
        </View>
      )}
      {embedded ? null : controlsVisible ? (
        <Animated.View
          entering={OVERLAY_ENTERING}
          exiting={OVERLAY_EXITING}
          pointerEvents="box-none"
          className="absolute inset-0"
        >
          {activeInputConnected ? (
            <Pressable
              accessibilityLabel={gt`Hide device controls`}
              className="absolute inset-0 bg-black/30"
              onPress={() => {
                setSwitcherOpen(false);
                setControlsVisible(false);
              }}
            />
          ) : null}
          <View className="px-3" style={{ paddingTop: Math.max(insets.top, 12) }}>
            <GlassSurface className="flex-row items-center gap-1 p-1">
              <SheetCloseButton accessibilityLabel={gt`Close device preview`} onClose={onClose} />
              {/* bottega: 1-tap title switcher when multiple devices run on this thread. */}
              {previews.length > 1 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Switch running device`}
                  onPress={() => setSwitcherOpen((open) => !open)}
                  className="min-w-0 flex-1 flex-row items-center justify-center gap-1.5 rounded-full px-2 py-1 active:bg-subtle"
                >
                  <View className="size-2 shrink-0 rounded-full bg-emerald-500" />
                  <AppText
                    numberOfLines={1}
                    className="shrink font-t3-medium text-sm text-foreground"
                  >
                    {dualActive && secondaryPreview
                      ? `${primaryPreview?.name ?? ""} + ${secondaryPreview.name}`
                      : (preview?.name ?? gt({ context: "screen title" })`Devices`)}
                  </AppText>
                  <View className="rounded-full bg-subtle px-1.5 py-0.5">
                    <AppText className="font-t3-semibold text-2xs text-foreground-muted">
                      {dualActive
                        ? `${previews.length}`
                        : `${activePreviewIndex + 1}/${previews.length}`}
                    </AppText>
                  </View>
                  <SymbolView
                    name={switcherOpen ? "chevron.up" : "chevron.down"}
                    size={11}
                    tintColorClassName="accent-icon-muted"
                  />
                </Pressable>
              ) : (
                <AppText numberOfLines={1} className="flex-1 text-center font-t3-medium text-base">
                  {preview?.name ?? gt({ context: "screen title" })`Devices`}
                </AppText>
              )}
              {canUseDual ? (
                <View className="flex-row items-center gap-1">
                  {dualActive && previews.length > 2 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={gt`Swap second device`}
                      onPress={() => {
                        const next = nextMobileSecondaryPreviewKey(
                          previews,
                          primaryPreview?.key ?? null,
                          secondaryPreview?.key ?? null,
                        );
                        if (next) setSecondaryKey(next);
                      }}
                      className="rounded-full bg-subtle px-2.5 py-1.5 active:opacity-80"
                    >
                      <AppText className="font-t3-medium text-2xs text-foreground">
                        <T context="verb, swaps the secondary simulator">Swap</T>
                      </AppText>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={dualActive ? gt`Single screen` : gt`Dual screen`}
                    onPress={() => setDualEnabled((current) => !current)}
                    className="rounded-full bg-subtle px-2.5 py-1.5 active:opacity-80"
                  >
                    <AppText className="font-t3-semibold text-2xs text-foreground">
                      {dualActive ? (
                        <T context="device layout toggle">Single</T>
                      ) : (
                        <T context="device layout toggle">Dual</T>
                      )}
                    </AppText>
                  </Pressable>
                </View>
              ) : null}
              <ControlPill
                accessibilityLabel={gt({ context: "device home button" })`Home`}
                icon="house"
                disabled={!activeInputConnected}
                onPress={pressHome}
              />
              <DeviceOptionsMenu items={menuItems} />
            </GlassSurface>
          </View>
          {/* bottega: Floating 1-tap quick-switcher card with inline Stop buttons. */}
          {switcherOpen && previews.length > 1 ? (
            <BottegaMobileDeviceSwitcher
              previews={previews}
              activeKey={preview?.key ?? null}
              stoppingKeys={stoppingKeys}
              onSelect={(key) => {
                if (dualActive && effectiveFocusedSlot === "secondary") {
                  if (key !== primaryPreview?.key) setSecondaryKey(key);
                } else {
                  setSelectedKey(key);
                }
                setSwitcherOpen(false);
              }}
              onStop={(target) => void shutDownPreview(target)}
              onCollapse={() => setSwitcherOpen(false)}
            />
          ) : null}
        </Animated.View>
      ) : (
        <View
          pointerEvents="box-none"
          className="absolute self-center"
          style={{
            top: Math.max(insets.top, 12),
            transform: [{ translateX: (handleBounds.left - handleBounds.right) / 2 }],
          }}
        >
          <GlassSurface className="flex-row items-center gap-1 p-1">
            <SheetCloseButton accessibilityLabel={gt`Close device preview`} onClose={onClose} />
            <ControlPill
              accessibilityLabel={gt`Show device controls`}
              icon="chevron.down"
              onPress={() => setControlsVisible(true)}
            />
          </GlassSurface>
        </View>
      )}
    </View>
  );
}

function DeviceOptionsMenu({ items }: { readonly items: ReadonlyArray<AppBarMenuItem> }) {
  const gt = useGT();
  return (
    <Menu
      actions={menuActionsFromAppBarItems(items)}
      isAnchoredToRight
      title={gt`Device options`}
      onPressAction={({ nativeEvent }) => {
        const action = findAppBarMenuItem(items, nativeEvent.event);
        if (action && !action.disabled) action.onPress();
      }}
    >
      <ControlPill icon="ellipsis" accessibilityLabel={gt`Device options`} />
    </Menu>
  );
}

function OpenDevicePreview({
  environmentId,
  preview,
  streamRef,
  onInputConnected,
}: {
  readonly environmentId: EnvironmentId;
  readonly preview: ThreadDevicePreview;
  readonly streamRef: RefObject<DeviceStreamRef | null>;
  readonly onInputConnected: (connected: boolean) => Promise<void>;
}) {
  const { session } = preview;
  const { themeVariables } = useAppearancePreferences();
  const gt = useGT();
  const [viewer] = useState(uuidv4);
  const { access, error, refresh } = useDeviceHubAccess(environmentId, session.hostId, viewer);
  const onUnauthorized = async () => refresh();
  return access ? (
    <DeviceStreamWebView
      ref={streamRef}
      access={access}
      platform={session.platform}
      deviceId={session.deviceId}
      serveSimOnly={preview.serveSimOnly}
      colors={{
        background: themeVariables["--color-sheet-solid"],
        foreground: themeVariables["--color-foreground"],
        muted: themeVariables["--color-foreground-muted"],
        buttonBackground: themeVariables["--color-secondary"],
        buttonForeground: themeVariables["--color-secondary-foreground"],
        buttonBorder: themeVariables["--color-secondary-border"],
      }}
      onUnauthorized={onUnauthorized}
      onInputConnected={onInputConnected}
    />
  ) : (
    <View className="flex-1 items-center justify-center gap-4 px-6">
      {error ? (
        <>
          <AppText selectable className="text-center text-sm text-foreground-muted">
            {error}
          </AppText>
          <View className="items-center">
            <Button label={gt`Retry`} tone="secondary" onPress={refresh} />
          </View>
        </>
      ) : (
        <>
          <AppActivityIndicator color={themeVariables["--color-icon"]} />
          <AppText className="text-sm text-foreground-muted">
            <T>Connecting to device...</T>
          </AppText>
        </>
      )}
    </View>
  );
}
