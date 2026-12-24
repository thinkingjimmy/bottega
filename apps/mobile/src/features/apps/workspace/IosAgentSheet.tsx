/**
 * [INPUT]: The selected model, originating composer's usage, and the root Models body.
 * [OUTPUT]: A Bottega-themed sheet with a navigation-bar Models/Usage control and prominent Done button on iOS and Android.
 * [POS]: Root container of the routed mobile composer Agent sheet.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { useGT, useLocale } from "gt-react-native";
import { use, useState, type ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";
import { AppBar } from "../../../components/ui/AppBar";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { RoutedFormSheetContext } from "../../../components/ui/RoutedFormSheetContext";
import { SegmentedControl } from "../../../components/ui/SegmentedControl";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { NativeStackScreenOptions } from "../../../native/StackHeader";
import type { AgentSheetPresentation } from "./agentSheetSession";
import { resolveIosAgentHeaderTabsWidth } from "./iosAgentQuickModels.logic";
import { useIosAgentSheetSurface } from "./iosAgentSheetTheme";
import { IosAgentUsage } from "./IosAgentUsage";

type AgentSheetTab = "models" | "usage";

function IosAgentHeaderTabs(props: {
  readonly tab: AgentSheetTab;
  readonly modelsLabel: string;
  readonly usageLabel: string;
  readonly onSelect: (tab: AgentSheetTab) => void;
}) {
  const width = resolveIosAgentHeaderTabsWidth(props.modelsLabel, props.usageLabel);
  return (
    <View style={{ width, maxWidth: "100%", height: 44, justifyContent: "center" }}>
      <SegmentedControl<AgentSheetTab>
        variant="system"
        size="large"
        role="tab"
        selected={props.tab}
        onSelect={props.onSelect}
        options={[
          { value: "models", label: props.modelsLabel },
          { value: "usage", label: props.usageLabel },
        ]}
      />
    </View>
  );
}

function AndroidAgentSheetHeader(props: {
  readonly tab: AgentSheetTab;
  readonly modelsLabel: string;
  readonly usageLabel: string;
  readonly doneLabel: string;
  readonly sheetBg: string;
  readonly onSelect: (tab: AgentSheetTab) => void;
  readonly onClose: () => void;
}) {
  const { colors } = useControlTheme();
  const inFormSheet = use(RoutedFormSheetContext);
  const { height, paddingTop, paddingBottom } = useToolbarLayout(inFormSheet);
  return (
    <View
      style={{
        backgroundColor: props.sheetBg,
        paddingTop: inFormSheet ? paddingTop + 6 : paddingTop,
        paddingBottom,
      }}
    >
      {inFormSheet ? (
        <View
          pointerEvents="none"
          className="absolute top-2 h-1 w-9 self-center rounded-full bg-foreground/20"
        />
      ) : null}
      <View className="flex-row items-center px-3" style={{ minHeight: height }}>
        <View className="w-11 shrink-0" />
        <View className="min-w-0 flex-1 items-center px-2">
          <IosAgentHeaderTabs
            tab={props.tab}
            modelsLabel={props.modelsLabel}
            usageLabel={props.usageLabel}
            onSelect={props.onSelect}
          />
        </View>
        <Pressable
          testID="agent-sheet-done-button"
          accessibilityRole="button"
          accessibilityLabel={props.doneLabel}
          onPress={props.onClose}
          className="size-11 shrink-0 items-center justify-center rounded-full active:opacity-70"
        >
          <View
            className="size-[34px] items-center justify-center rounded-full"
            style={{ backgroundColor: colors["--color-prominent-action"] }}
          >
            <SymbolView
              name="checkmark"
              size={16}
              weight="semibold"
              tintColor={colors["--color-prominent-action-foreground"]}
              type="monochrome"
            />
          </View>
        </Pressable>
      </View>
    </View>
  );
}

export function IosAgentSheet(props: {
  readonly presentation: AgentSheetPresentation;
  readonly environmentId: EnvironmentId | null;
  readonly selection: ModelSelection | null;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const locale = useLocale();
  const surface = useIosAgentSheetSurface();
  const [tab, setTab] = useState<AgentSheetTab>("models");
  const contextWindow = props.presentation.contextWindow ?? null;
  const usagePercent =
    contextWindow && contextWindow.maxTokens != null && contextWindow.maxTokens > 0
      ? Math.min(100, Math.round((100 * contextWindow.usedTokens) / contextWindow.maxTokens))
      : null;
  const modelsLabel = gt`Models`;
  const usageLabel = usagePercent !== null ? `${gt`Usage`} ${usagePercent}%` : gt`Usage`;
  const doneLabel = gt({ context: "button that closes the sheet" })`Done`;
  const optionsVersion = [tab, usagePercent, surface.sheetBg, locale];
  const renderHeaderTitle = () => (
    <IosAgentHeaderTabs
      tab={tab}
      modelsLabel={modelsLabel}
      usageLabel={usageLabel}
      onSelect={setTab}
    />
  );

  return (
    <>
      {Platform.OS === "android" ? (
        <>
          <NativeStackScreenOptions
            optionsVersion={optionsVersion}
            options={{
              headerShown: false,
              contentStyle: { backgroundColor: surface.sheetBg },
              title: modelsLabel,
            }}
          />
          <AndroidAgentSheetHeader
            tab={tab}
            modelsLabel={modelsLabel}
            usageLabel={usageLabel}
            doneLabel={doneLabel}
            sheetBg={surface.sheetBg}
            onSelect={setTab}
            onClose={props.onClose}
          />
        </>
      ) : (
        <>
          <AppBar
            title={modelsLabel}
            confirm={{
              label: doneLabel,
              onPress: props.onClose,
            }}
            search={null}
            optionsVersion={optionsVersion}
            hideBottomBorder
          />
          <NativeStackScreenOptions
            optionsVersion={optionsVersion}
            options={{
              headerBackVisible: false,
              contentStyle: { backgroundColor: surface.sheetBg },
              headerTitle: renderHeaderTitle,
            }}
          />
        </>
      )}
      <View className="flex-1" style={{ backgroundColor: surface.sheetBg }}>
        {tab === "models" ? (
          props.children
        ) : (
          <IosAgentUsage
            environmentId={props.environmentId}
            presentation={props.presentation}
            selection={props.selection}
            onClose={props.onClose}
          />
        )}
      </View>
    </>
  );
}
