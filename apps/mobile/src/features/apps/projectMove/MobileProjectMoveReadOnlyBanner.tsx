/**
 * [INPUT]: An active `ProjectMoveStatus` for the currently viewed project.
 * [OUTPUT]: Localized native lock `Notice` strip explaining why editing is temporarily read-only during a transfer or recovery.
 * [POS]: Shared by full-screen `AppRouteScreen` and tablet `SpaceSplitPreviewPane` so both surfaces report identical read-only move state.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectMoveStatus } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { Notice } from "../../../components/ui/Notice";
import { classifyMobileRecoveryKind } from "./mobileProjectMove.logic";

export function MobileProjectMoveReadOnlyBanner(props: {
  readonly activeMove: ProjectMoveStatus | null;
}) {
  const gt = useGT();
  const { activeMove } = props;
  if (!activeMove) return null;

  const recoveryKind = classifyMobileRecoveryKind(activeMove);
  const message =
    recoveryKind === "cancelling"
      ? gt`Cancelling transfer to ${{ target: activeMove.targetLabel }}. Editing is temporarily locked.`
      : recoveryKind === "revoked"
        ? gt`Connection to ${{ target: activeMove.targetLabel }} was turned off while verifying the move. Editing stays read-only until confirmed.`
        : recoveryKind === "unknown"
          ? gt`Checking whether ${{ target: activeMove.targetLabel }} received this project. Editing is temporarily locked.`
          : gt`Moving this project to ${{ target: activeMove.targetLabel }}. Editing is temporarily locked.`;

  return (
    <View className="px-4 pb-2" testID="project-move-app-readonly-notice">
      <Notice icon="lock" message={message} />
    </View>
  );
}
