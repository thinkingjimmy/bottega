/**
 * [INPUT]: A `project_move_request` turn item emitted by an agent on desktop/web, its environment ID, and muted icon color.
 * [OUTPUT]: Concise, read-only mobile timeline card or status row without any move initiation controls (Step 1 desktop/web only).
 * [POS]: Rendered by `ThreadFeed.tsx` so conversations containing project move proposals display cleanly on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { useGT } from "gt-react-native";
import { View, type ColorValue } from "react-native";

import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { useEnvironmentPresentation } from "../../../state/presentation";
import { classifyMobileProjectMoveProposal } from "./mobileProjectMove.logic";

const COMPUTER_SYMBOL: AppSymbolName = { ios: "desktopcomputer", android: "desktop_windows" };

export function MobileProjectMoveProposalCard(props: {
  readonly environmentId: EnvironmentId;
  readonly projectedItem: OrchestrationV2ProjectedTurnItem;
  readonly iconColor: ColorValue;
}) {
  const gt = useGT();
  const { presentation } = useEnvironmentPresentation(props.environmentId);
  const { item } = props.projectedItem;
  if (item.type !== "project_move_request") return null;

  const proposal = classifyMobileProjectMoveProposal(item);
  const projectLabel = proposal.projectTitle ?? gt`This project`;
  const targetLabel = proposal.targetLabel ?? gt`another computer`;
  const sourceLabel = presentation?.entry.target.label ?? String(props.environmentId);

  if (proposal.status === "pending") {
    return (
      <View
        testID="mobile-project-move-proposal-pending"
        className="mb-3 gap-1.5 rounded-[20px] border border-border bg-card-alt p-4"
      >
        <View className="flex-row items-center gap-2">
          <SymbolView
            name={COMPUTER_SYMBOL}
            size={15}
            tintColorClassName="accent-icon"
            type="monochrome"
          />
          <Text className="min-w-0 flex-1 font-t3-semibold text-sm text-foreground">
            {proposal.targetLabel
              ? gt`Move "${{ project: projectLabel }}" from ${{ source: sourceLabel }} to ${{ target: targetLabel }}`
              : gt`Move "${{ project: projectLabel }}" from ${{ source: sourceLabel }} to another computer`}
          </Text>
        </View>
        <Text className="font-sans text-xs leading-5 text-foreground-muted">
          {gt`Confirm this project move in Bottega on desktop or web. Starting a move from mobile is not available yet.`}
        </Text>
      </View>
    );
  }

  const icon: AppSymbolName =
    proposal.status === "started"
      ? "checkmark"
      : proposal.status === "waiting_turn_end"
        ? COMPUTER_SYMBOL
        : proposal.status === "declined"
          ? "minus"
          : "xmark";

  const statusLine =
    proposal.status === "waiting_turn_end"
      ? gt`Move "${{ project: projectLabel }}" · Waiting for this reply to finish before moving to ${{ target: targetLabel }}`
      : proposal.status === "started"
        ? gt`Move "${{ project: projectLabel }}" · Moving to ${{ target: targetLabel }}`
        : proposal.status === "declined"
          ? gt`Move "${{ project: projectLabel }}" · Declined`
          : gt`Previous move confirmation cancelled. Project or conversation changed.`;

  return (
    <View
      testID={`mobile-project-move-proposal-${proposal.status}`}
      className="mb-3 min-h-9 flex-row items-center gap-2 px-1"
    >
      <SymbolView name={icon} size={13} tintColor={props.iconColor} type="monochrome" />
      <Text className="flex-1 font-sans text-sm text-foreground-muted" numberOfLines={2}>
        {statusLine}
      </Text>
    </View>
  );
}
