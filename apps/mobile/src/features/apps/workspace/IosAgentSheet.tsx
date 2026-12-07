/**
 * [INPUT]: The selected model, originating composer's usage, and the root Models body.
 * [OUTPUT]: A Bottega-themed iOS sheet with a navigation-bar Models/Usage control and prominent Done button.
 * [POS]: Root container of the routed iOS composer sheet.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";
import { useGT, useLocale } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { AppBar } from "../../../components/ui/AppBar";
import { SegmentedControl } from "../../../components/ui/SegmentedControl";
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
    <View style={{ width, height: 44, justifyContent: "center" }}>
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
      <AppBar
        title={modelsLabel}
        confirm={{
          label: gt({ context: "button that closes the sheet" })`Done`,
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
