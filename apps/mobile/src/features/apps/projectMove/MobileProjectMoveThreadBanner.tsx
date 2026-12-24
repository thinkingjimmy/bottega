/**
 * [INPUT]: A thread's environment/project IDs, active move or moved-out notice from mobileProjectMoveStore, and direct environment connectivity.
 * [OUTPUT]: Read-only banner above the closed composer when a thread's project is actively moving, in recovery, or already moved to another computer.
 * [POS]: Mounted beside `ThreadHandoffCard` inside `ThreadDetailScreen.tsx`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { useProject } from "../../../state/entities";
import { useEnvironments } from "../../../state/environments";
import { useEnvironmentScope } from "../../../state/session";
import { openSettings } from "../../settings/settings-navigation";
import { resolveMobileThreadProjectMoveLock } from "./mobileProjectMove.logic";
import {
  useMobileProjectMoveStatus,
  useMobileProjectMovedOutNotice,
} from "./mobileProjectMoveStore";

export function MobileProjectMoveThreadBanner(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectTitle?: string | null | undefined;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const { environments, presentationById } = useEnvironments();
  const project = useProject(scopeProjectRef(props.environmentId, props.projectId));
  const activeMove = useMobileProjectMoveStatus(props.environmentId, props.projectId);
  const movedOut = useMobileProjectMovedOutNotice(props.environmentId, props.projectId);
  const lock = resolveMobileThreadProjectMoveLock({ activeMove, movedOut });

  const targetEnvId = lock?.kind === "moved_out" ? lock.targetEnvironmentId : null;
  const targetPresentation = targetEnvId ? presentationById.get(targetEnvId) : undefined;
  const canReadTarget = useEnvironmentScope(targetEnvId, AuthOrchestrationReadScope);
  const canOpenTargetDirectly =
    targetPresentation !== undefined &&
    targetPresentation.entry.enabled &&
    targetPresentation.connection.phase === "connected" &&
    canReadTarget;

  if (lock === null) return null;

  const sourceLabel =
    environments.find((env) => env.environmentId === props.environmentId)?.label ??
    String(props.environmentId);

  if (lock.kind === "moved_out") {
    const projectName =
      props.projectTitle?.trim() ||
      project?.title?.trim() ||
      lock.notice.workspaceRoot.split(/[/\\]/).filter(Boolean).at(-1) ||
      gt`This project`;

    return (
      <View
        testID="project-move-thread-readonly-banner"
        className="mx-3 mb-2 gap-2 rounded-xl border border-border-subtle bg-screen p-3"
      >
        <Text className="text-sm font-t3-bold text-foreground">
          {gt`"${{ project: projectName }}" moved to ${{ target: lock.targetLabel }}`}
        </Text>
        <Text className="text-sm text-foreground-secondary">
          {gt`This ${{ source: sourceLabel }} copy is read-only; auto-pull and scheduled tasks are paused.`}
        </Text>
        {canOpenTargetDirectly ? (
          <Button
            label={gt`Open on ${{ target: lock.targetLabel }}`}
            size="compact"
            icon="arrow.up.right"
            onPress={() =>
              navigation.navigate("BottegaApp", {
                environmentId: lock.targetEnvironmentId,
                projectId: lock.targetProjectId,
                appId: BOTTEGA_BASE_APP_ID,
              })
            }
          />
        ) : (
          <Button
            label={gt`Open Connect settings`}
            size="compact"
            onPress={() => openSettings(navigation, "SettingsEnvironments")}
          />
        )}
      </View>
    );
  }

  const isRevoked = lock.recoveryKind === "revoked";
  const title =
    lock.recoveryKind === "cancelling"
      ? gt`Cancelling transfer`
      : lock.recoveryKind === "revoked"
        ? gt`Connection to ${{ target: lock.targetLabel }} was turned off`
        : lock.recoveryKind === "unknown"
          ? gt`Checking whether ${{ target: lock.targetLabel }} received this project`
          : gt`Moving "${{ project: lock.status.projectTitle }}" to ${{ target: lock.targetLabel }}`;

  const detail =
    lock.recoveryKind === "cancelling"
      ? gt`Editing is temporarily locked while the transfer cancels.`
      : lock.recoveryKind === "revoked"
        ? gt`Reconnect in Connect settings on your computer to check whether the move finished. Editing stays read-only here.`
        : lock.recoveryKind === "unknown"
          ? gt`Editing is temporarily locked until the other computer confirms the transfer.`
          : gt`This conversation is temporarily read-only until the move finishes.`;

  return (
    <View
      testID="project-move-thread-moving-banner"
      className="mx-3 mb-2 gap-2 rounded-xl border border-border-subtle bg-screen p-3"
    >
      <Text
        className={cn(
          "text-sm font-t3-bold",
          isRevoked ? "text-danger-foreground" : "text-foreground",
        )}
      >
        {title}
      </Text>
      <Text className="text-sm text-foreground-secondary">{detail}</Text>
    </View>
  );
}
