/**
 * [INPUT]: Active Track sub-tab (pullRequests or issues) and enabled navigation tabs.
 * [OUTPUT]: Proposal 1 top-header PRs | Issues mode capsule with natural single-title degradation.
 * [POS]: Rendered inside SharedSlotTitle across iOS and Android Track headers so PR/Issue switching lives in the top bar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { use, useState } from "react";
import { Platform, View } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";
import { SegmentedControl } from "../../../components/ui/SegmentedControl";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import type { SharedSlotTab } from "../../layout/workspace/navigation-tab-order";
import { useEnabledNavigationTabs } from "../../layout/workspace/navigation-tabs";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import { resolveIosAgentHeaderTabsWidth } from "./iosAgentQuickModels.logic";
import { resolveTrackHeaderMode } from "./trackHeader.logic";

export function TrackHeaderTitle(props: { readonly tab: SharedSlotTab }) {
  const gt = useGT();
  const { scale } = useAndroidControlSizing();
  const enabledTabs = useEnabledNavigationTabs();
  const selectTab = useSelectWorkspaceTab();
  const tabActivity = use(NativeWorkspaceTabActivityContext);
  const tabActive = tabActivity?.active ?? true;
  // UIKit mutates UISegmentedControl on tap before leaving a retained tab whose React `selected`
  // prop stays pinned to this list; remount when the retained tab becomes active again.
  const [controlState, setControlState] = useState({ active: tabActive, generation: 0 });
  if (controlState.active !== tabActive) {
    setControlState({
      active: tabActive,
      generation:
        !controlState.active && tabActive ? controlState.generation + 1 : controlState.generation,
    });
  }

  const mode = resolveTrackHeaderMode(enabledTabs);
  const pullRequestsFullLabel = gt`Pull requests`;
  const issuesLabel = gt({ context: "screen title, list of issues" })`Issues`;

  if (mode === "single") {
    return (
      <Text
        allowFontScaling={Platform.OS === "ios"}
        maxFontSizeMultiplier={1.4}
        numberOfLines={1}
        className="font-t3-bold text-foreground"
        style={{ fontSize: 20 * scale, letterSpacing: -0.4 * scale }}
      >
        {props.tab === "issues" ? issuesLabel : pullRequestsFullLabel}
      </Text>
    );
  }

  const pullRequestsCompactLabel = gt({ context: "navigation tab, pull requests" })`PRs`;
  const width = resolveIosAgentHeaderTabsWidth(pullRequestsCompactLabel, issuesLabel);
  const isIos = Platform.OS === "ios";

  return (
    <View
      testID="track-header-mode-tabs"
      style={{
        width,
        maxWidth: "100%",
        height: isIos ? 44 : 40,
        justifyContent: "center",
      }}
    >
      <SegmentedControl<SharedSlotTab>
        key={controlState.generation}
        variant={isIos ? "system" : "standalone"}
        size={isIos ? "large" : "default"}
        role="tab"
        selected={props.tab}
        onSelect={(next) => {
          if (next !== props.tab) selectTab(next);
        }}
        options={[
          {
            value: "pullRequests",
            label: pullRequestsCompactLabel,
            accessibilityLabel: pullRequestsFullLabel,
          },
          {
            value: "issues",
            label: issuesLabel,
            accessibilityLabel: issuesLabel,
          },
        ]}
      />
    </View>
  );
}
