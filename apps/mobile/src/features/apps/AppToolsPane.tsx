/**
 * [INPUT]: A standalone App route, optional panel routes, and the width available to the page.
 * [OUTPUT]: A persistent split or full-width inspector with App tabs and native browser tabs.
 * [POS]: The App document never owns a browser, workspace tab, or conversation.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppDetail } from "@t3tools/contracts/bottega";
import Storage from "expo-sqlite/kv-store";
import { useGT } from "gt-react-native";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import type { AppBarAction } from "../../components/ui/AppBar.types";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useHardwareBack } from "../../lib/backHandler";
import { uuidv4 } from "../../lib/uuid";
import { LocalPreviewScreen } from "../browser/LocalPreviewRouteScreen";
import { AppWebView } from "./AppWebView";

function preference(key: string, fallback: boolean) {
  try {
    const open = Storage.getItemSync(key);
    const width = Number(Storage.getItemSync(key + ":width"));
    return { open: open === null ? fallback : open === "true", width: width >= 320 ? width : 400 };
  } catch {
    return { open: fallback, width: 400 };
  }
}

function remember(key: string, value: number | boolean) {
  void Storage.setItem(key, String(value)).catch(() => {});
}

export function useAppTools(app: AppDetail | null | undefined, environmentId: EnvironmentId) {
  const gt = useGT();
  const key = app ? "app-tools:" + JSON.stringify([environmentId, app.projectId, app.appId]) : "";
  const [state, update] = useState(() => ({
    key,
    ...preference(key, app?.manifest.panel?.initiallyOpen ?? false),
  }));
  if (state.key !== key)
    update({ key, ...preference(key, app?.manifest.panel?.initiallyOpen ?? false) });
  const [maximized, maximize] = useState(false);
  const [available, measure] = useState(0);
  const narrow = available < 720;
  const open = state.open;
  const setOpen = (next: boolean) => {
    update((prev) => ({ ...prev, open: next }));
    if (!next) maximize(false);
    if (key) remember(key, next);
  };
  const toggle: AppBarAction = {
    accessibilityLabel: gt`Toggle right panel`,
    icon: "sidebar.right",
    selected: open,
    onPress: () => setOpen(!open),
  };
  const width = Math.min(state.width, Math.max(320, available - 360));
  const resize = (value: number, commit: boolean) => {
    const next = Math.round(Math.max(320, Math.min(value, available - 360)));
    update((prev) => ({ ...prev, width: next }));
    if (commit) remember(key + ":width", next);
  };
  return {
    key,
    open,
    setOpen,
    toggle,
    measure,
    width,
    resize,
    narrow,
    maximized,
    maximize,
    covered: open && (narrow || maximized),
  };
}

function ToolButton({
  icon,
  label,
  press,
}: {
  icon: AppSymbolName;
  label: string;
  press: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={press}
      className="size-11 items-center justify-center active:opacity-60"
    >
      <SymbolView name={icon} size={17} tintColorClassName="accent-foreground" />
    </Pressable>
  );
}

export function AppToolsPane({
  tools,
  children,
  frame,
}: {
  tools: ReturnType<typeof useAppTools>;
  children: ReactNode;
  frame: Pick<
    ComponentProps<typeof AppWebView>,
    "app" | "origin" | "environmentId" | "onTask" | "onOpenProjectFile" | "visibleForAi"
  >;
}) {
  const gt = useGT();
  const [browsers, setBrowsers] = useState<string[]>([]);
  const [selected, select] = useState("pin-0");
  const pins = frame.app.manifest.panel?.tabs ?? [];
  const tabs: Array<{ id: string; title: string; route?: string }> = [
    ...pins.map((tab, i) => ({ ...tab, id: "pin-" + i })),
    ...browsers.map((id, i) => ({ id, title: gt`Browser` + " " + (i + 1) })),
  ];
  const start = useRef(0);
  const add = () => {
    const id = uuidv4();
    setBrowsers((prev) => [...prev, id]);
    select(id);
  };
  const close = (id: string) => {
    const next = browsers.filter((tab) => tab !== id);
    setBrowsers(next);
    if (selected === id) select(next.at(-1) ?? "pin-0");
  };
  useHardwareBack(tools.open, () => {
    tools.setOpen(false);
    return true;
  });
  return (
    <View className="flex-1 flex-row" onLayout={(e) => tools.measure(e.nativeEvent.layout.width)}>
      <View style={tools.covered ? { display: "none" } : { flex: 1 }}>{children}</View>
      <View
        className="border-l border-border bg-screen"
        style={
          !tools.open ? { display: "none" } : tools.covered ? { flex: 1 } : { width: tools.width }
        }
      >
        <View className="flex-row items-center border-b border-border">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="flex-1"
            keyboardShouldPersistTaps="handled"
          >
            {tabs.map((tab) => (
              <Pressable
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: selected === tab.id }}
                onPress={() => select(tab.id)}
                className="h-11 justify-center px-3"
              >
                <AppText
                  numberOfLines={1}
                  className={
                    selected === tab.id ? "font-semibold text-foreground" : "text-muted-foreground"
                  }
                >
                  {tab.title}
                </AppText>
              </Pressable>
            ))}
          </ScrollView>
          <ToolButton icon="plus" label={gt`New tab`} press={add} />
          {!tools.narrow && (
            <ToolButton
              icon={
                tools.maximized
                  ? "arrow.down.right.and.arrow.up.left"
                  : "arrow.up.left.and.arrow.down.right"
              }
              label={tools.maximized ? gt`Restore panel` : gt`Maximize panel`}
              press={() => tools.maximize(!tools.maximized)}
            />
          )}
          <ToolButton icon="xmark" label={gt`Close panel`} press={() => tools.setOpen(false)} />
        </View>
        {!tabs.length && (
          <Pressable
            className="flex-1 items-center justify-center"
            accessibilityRole="button"
            onPress={add}
          >
            <AppText className="font-medium text-foreground">{gt`Browser`}</AppText>
          </Pressable>
        )}
        {tabs.map((tab) => (
          <View key={tab.id} style={tab.id === selected ? { flex: 1 } : { display: "none" }}>
            {tab.route !== undefined ? (
              <AppWebView
                key={JSON.stringify([frame.origin, frame.app.snapshotId, tab.route])}
                {...frame}
                surface="panel"
                route={tab.route}
                onRoute={() => {}}
                visibleForAi={frame.visibleForAi && tools.open && selected === tab.id}
              />
            ) : (
              <LocalPreviewScreen
                embedded
                environmentId={frame.environmentId}
                url=""
                onClose={() => close(tab.id)}
              />
            )}
          </View>
        ))}
        {tools.open && !tools.covered && (
          <View
            className="absolute inset-y-0 -left-1.5 w-3"
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => {
              start.current = e.nativeEvent.pageX + tools.width;
            }}
            onResponderMove={(e) => tools.resize(start.current - e.nativeEvent.pageX, false)}
            onResponderRelease={(e) => tools.resize(start.current - e.nativeEvent.pageX, true)}
          />
        )}
      </View>
    </View>
  );
}
