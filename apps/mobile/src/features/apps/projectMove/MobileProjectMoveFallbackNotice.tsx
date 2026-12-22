/**
 * [INPUT]: A Base table fallback reason (missing tableId, deleted table, lookup error, or deleted custom App), target computer label, optional original name, and dismiss callback.
 * [OUTPUT]: Dismissible native `Notice` strip shown above the target project's live writable Base table list.
 * [POS]: Renders Scene 2 (Artboard 10) fallback guidance inside AppRouteScreen without ever opening a newly created same-named table.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { View } from "react-native";

import { Notice } from "../../../components/ui/Notice";
import type { MobileMovedTargetTableFallbackReason } from "./resolveMovedTarget";

export interface MobileProjectMoveFallbackBannerInfo {
  readonly reason: MobileMovedTargetTableFallbackReason;
  readonly targetEnvironmentLabel: string;
  readonly originalTableName?: string | undefined;
  readonly originalAppName?: string | undefined;
}

export function MobileProjectMoveFallbackNotice(props: {
  readonly info: MobileProjectMoveFallbackBannerInfo;
  readonly onDismiss: () => void;
}) {
  const gt = useGT();
  const { reason, targetEnvironmentLabel, originalTableName, originalAppName } = props.info;

  const message =
    reason === "app_deleted"
      ? originalAppName
        ? gt`Couldn’t locate "${{ app: originalAppName }}" on ${{ target: targetEnvironmentLabel }}. Choose a table below.`
        : gt`Couldn’t locate the original App on ${{ target: targetEnvironmentLabel }}. Choose a table below.`
      : originalTableName
        ? gt`Couldn’t locate original "${{ table: originalTableName }}" table. It may have been deleted on ${{ target: targetEnvironmentLabel }} or can’t be confirmed. Choose a table below. Newer tables with the same name won’t open automatically.`
        : gt`Couldn’t confirm the original table on ${{ target: targetEnvironmentLabel }}. Choose a table below. Newer tables with the same name won’t open automatically.`;

  return (
    <View className="px-4 pb-2" testID="project-move-table-fallback-notice">
      <Notice
        icon="info.circle"
        message={message}
        dismissLabel={gt`Dismiss notice`}
        onDismiss={props.onDismiss}
      />
    </View>
  );
}
