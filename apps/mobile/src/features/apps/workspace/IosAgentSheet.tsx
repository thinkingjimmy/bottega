/**
 * [INPUT]: The model search, selected model and originating composer's usage.
 * [OUTPUT]: A model-first sheet with a native picker below the navigation bar.
 * [POS]: Root view of the routed iOS composer sheet.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { KeyboardController } from "react-native-keyboard-controller";
import type { SearchBarCommands } from "react-native-screens";
import { AppBar, type AppBarSearch } from "../../../components/ui/AppBar";
import { SegmentedControl } from "../../../components/ui/SegmentedControl";
import { useBarInset } from "../../../components/ui/useBarInset";
import type { AgentSheetPresentation } from "./agentSheetSession";
import { IosAgentUsage } from "./IosAgentUsage";

type AgentSheetTab = "models" | "usage";

export function IosAgentSheet(props: {
  readonly presentation: AgentSheetPresentation;
  readonly environmentId: EnvironmentId | null;
  readonly selection: ModelSelection | null;
  readonly onClose: () => void;
  readonly search: AppBarSearch;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const [tab, setTab] = useState<AgentSheetTab>("models");
  const requestedTab = useRef<AgentSheetTab>("models");
  const searchBar = useRef<SearchBarCommands>(null);
  const top = useBarInset();
  const selectTab = async (next: AgentSheetTab) => {
    requestedTab.current = next;
    if (next === tab) return;
    if (next === "usage") {
      // UIKit presents search over the sheet. End that presentation while its toolbar still exists.
      searchBar.current?.setActive(false);
      await KeyboardController.dismiss();
      if (requestedTab.current !== next) return;
      props.search.onChangeText("");
    }
    setTab(next);
  };
  return (
    <>
      <AppBar
        title={gt`Thread settings`}
        onClose={props.onClose}
        optionsVersion={tab}
        search={tab === "models" ? { ...props.search, nativeRef: searchBar } : null}
        hideBottomBorder
      />
      <View className="flex-1 bg-sheet" style={{ paddingTop: top }}>
        <SegmentedControl<AgentSheetTab>
          className="mx-4 mb-2 mt-1"
          variant="system"
          size="large"
          role="tab"
          selected={tab}
          onSelect={selectTab}
          options={[
            { value: "models", label: gt`Models` },
            { value: "usage", label: gt`Context and usage` },
          ]}
        />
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
