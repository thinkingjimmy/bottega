/**
 * [INPUT]: Selected mobile Worktrees settings targets, scope state, and managed switch state.
 * [OUTPUT]: WorktreeFastCheckoutSection rendering the Fast worktree checkout switch under Advanced.
 * [POS]: Bottega mobile Worktrees Advanced section moved out of Labs into SettingsWorktreesRouteScreen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT } from "gt-react-native";

import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import type { ScopedMobileSettingsTarget } from "../../settings/settings-scoped-server";

export function WorktreeFastCheckoutSection(props: {
  readonly targets: readonly ScopedMobileSettingsTarget[];
  readonly projectSelected: boolean;
  readonly value: boolean | null;
  readonly disabled: boolean;
  readonly managedReason: string | undefined;
  readonly onValueChange: (value: boolean) => void;
}) {
  const gt = useGT();
  if (
    isHidden("worktrees") ||
    props.projectSelected ||
    props.targets.length === 0 ||
    props.targets.some(
      ({ environment }) =>
        environment.serverConfig.environment.capabilities.fastWorktreeCheckout !== true,
    )
  ) {
    return null;
  }
  const subtitle = gt`On Windows and Linux, prepares a new thread’s worktree while you type. If you don’t send, it’s deleted after five minutes. On a Mac, clones new worktrees from a cached checkout, which is deleted when you turn this off.`;
  const reason = props.managedReason;
  return (
    <SettingsSection title={gt({ context: "settings section" })`Advanced`}>
      <SettingsSwitchRow
        icon="bolt.circle"
        label={gt`Fast worktree checkout`}
        subtitle={reason === undefined ? subtitle : gt`${{ subtitle }} ${{ reason }}`}
        value={props.value}
        disabled={props.disabled}
        onValueChange={props.onValueChange}
      />
    </SettingsSection>
  );
}
