/**
 * [INPUT]: Optimistic mobile preferences, native settings navigation and shared sidebar templates.
 * [OUTPUT]: Sidebar choices and a native, immediately applied field editor with undo.
 * [POS]: Appearance subpages shared by iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import {
  ORGANIZATIONS,
  sidebarFieldLabel,
  TEMPLATE_IDS,
  TEMPLATE_LABELS,
  SIDEBAR_SKETCHES,
  applySidebarRowPreset,
  editableLines,
  isFolderField,
  isUniformCardHeight,
  readSidebarRows,
  setUniformCardHeight,
  type SidebarChoice,
} from "@t3tools/client-runtime/bottega/sidebar-templates";
import {
  insertSidebarRowSpacer,
  moveSidebarRowToken,
  setSidebarRowTokenForm,
  sidebarRowItemForms,
  type SidebarRowLayout,
  type SidebarRowVisibleLine,
  type SidebarRowItemForm,
  type SidebarRowToken,
} from "@t3tools/client-runtime/thread-row-layout";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT, useMessages, type Msg } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useResolveClassNames } from "uniwind";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Menu } from "../../../components/ui/Menu";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { ThemedSwitch } from "../../../components/ui/ThemedSwitch";
import { cn } from "../../../lib/cn";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import {
  mobileProjectGroupingModePatch,
  resolveMobileProjectGroupingSettings,
} from "../../../state/project-grouping.logic";
import { useAtomCommand } from "../../../state/use-atom-command";
import { SettingsScreen } from "../../settings/components/SettingsScreen";
import {
  hasMobileSidebarTemplate,
  mobileSidebarPatch,
  mobileSidebarSelection,
  type MobileSidebarEdit,
} from "./sidebarPreferences";

function useSidebarSettings() {
  const state = useAtomValue(mobilePreferencesAtom);
  const save = useAtomCommand(saveMobilePreferences);
  if (!AsyncResult.isSuccess(state)) return null;
  const preferences = state.value;
  const selection = mobileSidebarSelection(preferences);
  const update = (next: SidebarRowLayout, edit: MobileSidebarEdit = "template") =>
    void save({ transform: (current) => mobileSidebarPatch(current, next, edit) });
  return { ...selection, preferences, save, update };
}

function Content({ children }: { readonly children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <ScreenScrollView
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}
      className="flex-1"
      contentContainerClassName="px-5 pt-3 gap-5"
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 24 }}
    >
      {children}
    </ScreenScrollView>
  );
}

function Choices<T extends SidebarChoice>({
  title,
  options,
  value,
  onSelect,
  onReset,
}: {
  readonly title: string;
  readonly value: T;
  readonly options: readonly { id: T; label: string | Msg }[];
  readonly onSelect: (v: T) => void;
  readonly onReset: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { color: ink } = useResolveClassNames("text-foreground");
  const { color: muted } = useResolveClassNames("text-foreground-muted");
  return (
    <View>
      <View className="min-h-11 flex-row items-center justify-between">
        <Text className="shrink font-t3-medium text-base text-foreground">{title}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Reset ${{ setting: title }}`}
          className="size-11 items-center justify-center active:opacity-60"
          onPress={onReset}
        >
          <SymbolView
            name="arrow.uturn.backward"
            size={15}
            tintColorClassName="accent-icon-muted"
          />
        </Pressable>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={title} className="flex-row gap-1.5">
        {options.map(({ id, label }) => {
          const active = id === value;
          const [primary, secondary] = SIDEBAR_SKETCHES[id];
          return (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityLabel={m(label)}
              accessibilityState={{ checked: active }}
              onPress={() => onSelect(id)}
              style={{ flex: id === "projects" ? 0.85 : id === "working" ? 1.2 : 1 }}
              className={cn(
                "min-h-[72px] items-center justify-center gap-1.5 rounded-lg border px-0.5 py-2 active:opacity-70",
                active ? "border-foreground bg-subtle" : "border-border bg-card",
              )}
            >
              <Svg
                width={id === "projects" || id === "working" || id === "inbox" ? 44 : 38}
                height={22}
                viewBox="0 0 56 24"
                fill="none"
                stroke={String(active ? ink : muted)}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={id === "custom" ? 1.6 : 2.6}
              >
                <Path d={primary} strokeWidth={id === "projects" ? 1.7 : undefined} />
                {secondary ? <Path d={secondary} opacity={0.42} /> : null}
              </Svg>
              <Text
                className={cn(
                  "text-center text-xs",
                  active ? "font-t3-medium text-foreground" : "text-foreground-muted",
                )}
              >
                {m(label)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Setting({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <View className="min-h-16 flex-row items-center justify-between gap-2">
      <Text className="min-w-0 shrink text-base text-foreground">{title}</Text>
      {children}
    </View>
  );
}

function Segments({
  title,
  choices,
  second,
  onChange,
}: {
  readonly title: string;
  readonly choices: readonly [string, string];
  readonly second: boolean;
  readonly onChange: (v: boolean) => void;
}) {
  return (
    <Setting title={title}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={title}
        className="max-w-[62%] flex-row rounded-lg bg-subtle p-0.5"
      >
        {choices.map((choice, i) => {
          const selected = second === (i === 1);
          return (
            <Pressable
              key={choice}
              onPress={() => onChange(i === 1)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              className={cn(
                "min-h-11 shrink items-center justify-center rounded-md px-2.5",
                selected && "bg-card shadow-sm",
              )}
            >
              <Text
                className={cn(
                  "text-center text-sm",
                  selected ? "font-t3-medium text-foreground" : "text-foreground-muted",
                )}
              >
                {choice}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Setting>
  );
}

export function SidebarSettingsScreen() {
  const gt = useGT();
  const navigation = useNavigation();
  const state = useSidebarSettings();
  if (!state) return null;
  const { layout, preset, organization, save, input, update, preferences } = state;
  const grouping = resolveMobileProjectGroupingSettings(preferences).sidebarProjectGroupingMode;
  const order = preferences.sidebarProjectSortOrder === "created_at" ? "created_at" : "updated_at";
  const orders = [
    { id: "updated_at", title: gt`Last user message` },
    { id: "created_at", title: gt`Created at` },
  ] as const;
  return (
    <SettingsScreen title={gt`Customize sidebar`}>
      <Content>
        <Choices
          title={gt`Thread organization`}
          options={ORGANIZATIONS}
          value={organization}
          onSelect={(id) =>
            void save({
              boringSidebarEnabled: id === "projects",
              workingShelfEnabled: id === "working",
            })
          }
          onReset={() => void save({ boringSidebarEnabled: false, workingShelfEnabled: true })}
        />
        <Choices
          title={gt`Thread template`}
          options={TEMPLATE_IDS.map((id) => ({ id, label: TEMPLATE_LABELS[id] }))}
          value={preset}
          onSelect={(id) => {
            if (id === "custom") {
              if (
                preset !== "custom" &&
                (input.folders ? input.profiles.customFolders : input.profiles.customInbox)
              )
                update(readSidebarRows(input, true));
              navigation.navigate("SettingsSidebarTemplate");
            } else update(applySidebarRowPreset(layout, id, input));
          }}
          onReset={() => update(applySidebarRowPreset(layout, "compact", input), "reset")}
        />
        <View>
          <Segments
            title={gt`Empty rows`}
            choices={[gt`Auto-collapse`, gt`Keep empty rows`]}
            second={isUniformCardHeight(layout)}
            onChange={(value) => update(setUniformCardHeight(layout, value), "emptyRows")}
          />
          <Setting title={gt`Merge the same repository across environments`}>
            <ThemedSwitch
              accessibilityLabel={gt`Merge the same repository across environments`}
              value={grouping !== "separate"}
              onValueChange={(v) =>
                void save(mobileProjectGroupingModePatch(v ? "repository" : "separate"))
              }
            />
          </Setting>
          <Setting title={gt`Project order`}>
            <Menu
              accessibilityRole="button"
              accessibilityLabel={gt`Project order`}
              actions={orders.map((o) => ({ ...o, state: order === o.id ? "on" : "off" }))}
              onPressAction={({ nativeEvent }) =>
                void save({
                  sidebarProjectSortOrder:
                    nativeEvent.event === "created_at" ? "created_at" : "updated_at",
                })
              }
            >
              <View className="min-h-11 flex-row items-center gap-2 rounded-lg border border-border bg-card px-3">
                <Text className="text-sm text-foreground">
                  {orders.find((o) => o.id === order)?.title}
                </Text>
                <SymbolView name="chevron.down" size={12} tintColorClassName="accent-icon-muted" />
              </View>
            </Menu>
          </Setting>
          <Segments
            title={gt`Footer usage display`}
            choices={[
              gt({ context: "sidebar footer usage display mode" })`Button`,
              gt({ context: "sidebar footer usage display mode" })`Rings`,
            ]}
            second={preferences.sidebarUsageStyle !== "button"}
            onChange={(rings) => void save({ sidebarUsageStyle: rings ? "rings" : "button" })}
          />
        </View>
      </Content>
    </SettingsScreen>
  );
}

interface FieldAction {
  readonly title: string;
  readonly run: () => void;
  readonly selected?: boolean;
}
function Actions({
  label,
  actions,
  children,
}: {
  readonly label: string;
  readonly actions: FieldAction[];
  readonly children: ReactNode;
}) {
  return (
    <Menu
      accessibilityLabel={label}
      accessibilityRole="button"
      actions={actions.map((action, i) => ({
        id: String(i),
        title: action.title,
        ...(action.selected ? { state: "on" as const } : {}),
      }))}
      onPressAction={({ nativeEvent }) => actions[Number(nativeEvent.event)]?.run()}
    >
      {children}
    </Menu>
  );
}

export function SidebarTemplateScreen() {
  const gt = useGT();
  const m = useMessages();
  const state = useSidebarSettings();
  const [undo, setUndo] = useState<{ layout: SidebarRowLayout; explicit: boolean }[]>([]);
  const [selected, setSelected] = useState<SidebarRowVisibleLine>();
  if (!state) return null;
  const { layout, update, input } = state;
  const lines = editableLines(input.folders);
  const target =
    selected && lines.includes(selected)
      ? selected
      : input.folders || layout.middle.some((t) => t.id === "title")
        ? "bottom"
        : "middle";
  const labels = [gt`First line`, gt`Second line`, gt`Third line`];
  const label = (id: SidebarRowToken["id"]) => m(sidebarFieldLabel(id));
  const formLabels: Record<SidebarRowItemForm, string> = {
    compact: gt`Icon only`,
    wide: gt`Icon and name`,
    truncate: gt`One line`,
    wrap: gt`Wrap to two lines`,
  };
  const change = (next: SidebarRowLayout, edit: MobileSidebarEdit = "template") => {
    setUndo([
      ...undo.slice(-24),
      { layout, explicit: hasMobileSidebarTemplate(state.preferences) },
    ]);
    update(next, edit);
  };
  const add = (line: SidebarRowVisibleLine, key: string) => {
    setSelected(line);
    const index = layout[line].length - (input.folders && line === "top" ? 1 : 0);
    change(
      key === "spacer"
        ? insertSidebarRowSpacer(layout, line, index).layout
        : moveSidebarRowToken(layout, key, line, index),
    );
  };
  const available = [
    ...layout.hidden.filter((t) => t.id !== "terminals" && (!input.folders || isFolderField(t))),
    { key: "spacer", id: "spacer" as const, form: null },
  ];
  function field(token: SidebarRowToken, line: SidebarRowVisibleLine, index: number) {
    const name = label(token.id);
    if (input.folders && token.id === "time")
      return (
        <View key={token.key} className="ml-auto min-h-11 flex-row items-center gap-1 px-1">
          <SymbolView name="clock" size={14} tintColorClassName="accent-icon-muted" />
          <Text className="text-xs text-foreground-muted">{name}</Text>
        </View>
      );
    const actions: FieldAction[] = sidebarRowItemForms(token.id).map((form) => ({
      title: formLabels[form],
      selected: token.form === form,
      run: () => change(setSidebarRowTokenForm(layout, token.key, form)),
    }));
    if (!(input.folders && token.id === "title")) {
      const offset = input.folders && line === "top" ? 1 : 0;
      if (index > offset)
        actions.push({
          title: gt`Move left`,
          run: () => change(moveSidebarRowToken(layout, token.key, line, index - 1)),
        });
      if (index < layout[line].length - 1 - offset)
        actions.push({
          title: gt`Move right`,
          run: () => change(moveSidebarRowToken(layout, token.key, line, index + 1)),
        });
      lines.forEach((other, i) => {
        if (other !== line)
          actions.push({
            title:
              i === 0
                ? gt`Move to first line`
                : i === 1
                  ? gt`Move to second line`
                  : gt`Move to third line`,
            run: () => add(other, token.key),
          });
      });
      if (token.id !== "title")
        actions.push({
          title: gt`Remove`,
          run: () => change(moveSidebarRowToken(layout, token.key, "hidden", 0)),
        });
    }
    return (
      <Actions key={token.key} label={name} actions={actions}>
        <View className="min-h-11 flex-row items-center gap-1 rounded-md border border-border bg-card px-2">
          <Text className="text-sm text-foreground">{name}</Text>
          <SymbolView name="chevron.down" size={11} tintColorClassName="accent-icon-muted" />
        </View>
      </Actions>
    );
  }
  return (
    <SettingsScreen
      title={gt`Custom template`}
      actions={[
        {
          icon: "arrow.uturn.backward",
          accessibilityLabel: gt`Undo`,
          disabled: !undo.length,
          onPress: () => {
            const previous = undo.at(-1);
            if (previous) {
              setUndo(undo.slice(0, -1));
              update(previous.layout, previous.explicit ? "template" : "reset");
            }
          },
        },
        {
          icon: "arrow.clockwise",
          accessibilityLabel: gt`Reset`,
          onPress: () => change(applySidebarRowPreset(layout, "compact", input), "reset"),
        },
      ]}
    >
      <Content>
        {lines.map((line, i) => (
          <View key={line}>
            <View className="min-h-11 flex-row items-center justify-between">
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: target === line }}
                onPress={() => setSelected(line)}
                className="min-h-11 flex-row items-center gap-2"
              >
                <Text className="font-t3-medium text-base text-foreground">{labels[i]}</Text>
                {target === line ? (
                  <SymbolView name="checkmark" size={13} tintColorClassName="accent-icon-muted" />
                ) : null}
              </Pressable>
              <Actions
                label={gt`Add to ${{ line: labels[i] }}`}
                actions={available.map((t) => ({
                  title: label(t.id),
                  run: () => add(line, t.key),
                }))}
              >
                <View className="min-h-11 flex-row items-center gap-1 px-1">
                  <SymbolView name="plus" size={13} tintColorClassName="accent-icon-muted" />
                  <Text className="text-sm text-foreground-muted">{gt`Add`}</Text>
                </View>
              </Actions>
            </View>
            <View
              className="min-h-[60px] flex-row flex-wrap items-center gap-1.5 rounded-lg bg-subtle p-2"
              onTouchStart={() => setSelected(line)}
            >
              {layout[line].map((t, j) => field(t, line, j))}
            </View>
          </View>
        ))}
        <View className="gap-2">
          <View className="min-h-9 flex-row items-center justify-between gap-2">
            <Text className="font-t3-medium text-base text-foreground">{gt`Available fields`}</Text>
            <Text className="shrink text-right text-xs text-foreground-muted">
              {target === "top"
                ? gt`Tap to add to the first line`
                : target === "middle" || input.folders
                  ? gt`Tap to add to the second line`
                  : gt`Tap to add to the third line`}
            </Text>
          </View>
          <View className="flex-row flex-wrap gap-1.5">
            {available.map((token) => (
              <Pressable
                key={token.key}
                accessibilityRole="button"
                accessibilityLabel={label(token.id)}
                onPress={() => add(target, token.key)}
                className="min-h-11 flex-row items-center gap-1 rounded-md bg-subtle px-2.5 active:opacity-60"
              >
                <SymbolView name="plus" size={12} tintColorClassName="accent-icon-muted" />
                <Text className="text-sm text-foreground">{label(token.id)}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Content>
    </SettingsScreen>
  );
}
