/**
 * [INPUT]: Scoped worktree settings, branch naming, feature visibility, and the shared Advanced disclosure.
 * [OUTPUT]: WorktreesSettingsPanel with creation, branch, and advanced submodules, fast checkout, and cleanup controls.
 * [POS]: Settings page for worktrees in the web and desktop clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
// bottega: Apply the shared feature policy and mount FastWorktreeCheckoutRow under Advanced.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { FastWorktreeCheckoutRow } from "~/bottega/settings/FastWorktreeCheckoutRow";
import { useGT } from "gt-react";

import { AdvancedSettings } from "./AdvancedSettings";
import { BranchNamingSettings } from "./BranchNamingSettings";
import { WorktreeSubmodulesRow } from "./ProjectDefaultsSettings";
import { ScopedSwitch } from "./ScopedSwitch";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useWorktreeCleanupSections, WorktreesDirectoryRow } from "./StorageSettings";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

function StartFromRemoteRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      serverScoped
      settingKeys={["newWorktreesStartFromOrigin"]}
      {...searchableSetting("start-from-origin")}
      description={gt`Uses the latest commit of the base branch’s tracked remote branch, even if its name differs. Otherwise uses the same-named branch on origin. Uses your local branch if that remote branch is missing.`}
      resetAction={
        settings.newWorktreesStartFromOrigin !==
        DEFAULT_UNIFIED_SETTINGS.newWorktreesStartFromOrigin ? (
          <SettingResetButton
            ariaLabel={gt`Reset new worktrees start from remote to default`}
            onClick={() =>
              updateSettings({
                newWorktreesStartFromOrigin: DEFAULT_UNIFIED_SETTINGS.newWorktreesStartFromOrigin,
              })
            }
          />
        ) : null
      }
      control={
        <ScopedSwitch
          settingKeys={["newWorktreesStartFromOrigin"]}
          checked={settings.newWorktreesStartFromOrigin}
          onCheckedChange={(checked) =>
            updateSettings({ newWorktreesStartFromOrigin: Boolean(checked) })
          }
          aria-label={gt`Start new worktrees from remote by default`}
        />
      }
    />
  );
}

export function WorktreesSettingsPanel() {
  const gt = useGT();
  const { scope } = useSettingsScope();
  const isProjectScope = scope.kind === "project" || scope.kind === "checkout";
  const { cleanup, searchTargetFallbacks } = useWorktreeCleanupSections();
  const creationTitle = gt({ context: "settings section about creating worktrees" })`Creation`;

  return (
    <SettingsPageContainer searchTargetFallbacks={searchTargetFallbacks}>
      <SettingsSection id="worktree-creation" title={creationTitle}>
        {!isProjectScope && <WorktreesDirectoryRow />}
        <StartFromRemoteRow />
      </SettingsSection>
      <SettingsSection id="worktree-branches" title={gt`Branches`}>
        <BranchNamingSettings />
      </SettingsSection>

      {/* bottega: Keep submodules, fast checkout, and all worktree cleanup controls grouped inside Advanced. */}
      <AdvancedSettings
        variant="heading"
        targetIds={[
          "worktree-submodules",
          "worktree-fast-checkout",
          "storage-worktrees",
          "storage-worktree-keep-when",
        ]}
      >
        <SettingsSection title={creationTitle}>
          <WorktreeSubmodulesRow />
          {/* bottega: Keep worktrees feature visibility guard on the moved row. */}
          {!isHidden("worktrees") ? <FastWorktreeCheckoutRow /> : null}
        </SettingsSection>
        {cleanup}
      </AdvancedSettings>
    </SettingsPageContainer>
  );
}
