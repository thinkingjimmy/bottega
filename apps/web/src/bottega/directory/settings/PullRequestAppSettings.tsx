/**
 * [INPUT]: Existing device preferences, scoped PR settings, and environment routing permissions.
 * [OUTPUT]: PR opening, review, merge, template, and sharing controls.
 * [POS]: Settings shown by the Pull Requests App.
 * [PROTOCOL]: Update this header when making changes.
 */

import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { PULL_REQUEST_MERGE_METHOD_LABELS } from "~/components/pullRequest/pullRequestDetail.logic";
import { PullRequestRoutingSettings } from "~/components/settings/PullRequestRoutingSettings";
import { useSettingsScope } from "~/components/settings/SettingsScopeContext";
import {
  PullRequestTemplateSettings,
  SourceControlWritingSettingsSection,
} from "~/components/settings/SourceControlWritingSettings";
import {
  SettingResetButton,
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { useClientSettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { useEnvironments, usePrimaryEnvironment } from "~/state/environments";

function PullRequestLinksOpenInAppSetting() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const openInApp = useClientSettings((settings) => settings.pullRequestLinksOpenInApp);
  const updateSettings = useUpdatePrimarySettings();

  return (
    <SettingsRow
      devicePreference
      {...searchableSetting("pull-request-links-open-in-app")}
      description={gt(
        "Clicking a pull request link opens it in Bottega. Turn off to open pull request links like any other link, on your git host.",
      )}
      resetAction={
        openInApp ? null : (
          <SettingResetButton
            ariaLabel={gt("Reset open pull requests in Bottega to default")}
            onClick={() => updateSettings({ pullRequestLinksOpenInApp: true })}
          />
        )
      }
      control={
        <Switch
          checked={openInApp}
          onCheckedChange={(checked) =>
            updateSettings({ pullRequestLinksOpenInApp: Boolean(checked) })
          }
          aria-label={gt("Open pull requests in Bottega")}
        />
      }
    />
  );
}

function PullRequestOpeningSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const proactivePanelsEnabled = useClientSettings((settings) => settings.proactivePanelsEnabled);
  const updateSettings = useUpdatePrimarySettings();
  return (
    <SettingsSection id="pull-requests" title={gt("Opening")}>
      <SettingsRow
        devicePreference
        {...setting("proactive-panels")}
        description={gt(
          "Open linked pull requests first. Otherwise, open Changes for edits to at least 3 files or 50 lines.",
        )}
        resetAction={
          proactivePanelsEnabled !== DEFAULT_UNIFIED_SETTINGS.proactivePanelsEnabled ? (
            <SettingResetButton
              ariaLabel={gt("Reset proactive panels to default")}
              onClick={() =>
                updateSettings({
                  proactivePanelsEnabled: DEFAULT_UNIFIED_SETTINGS.proactivePanelsEnabled,
                })
              }
            />
          ) : null
        }
        control={
          <Switch
            checked={proactivePanelsEnabled}
            onCheckedChange={(checked) =>
              updateSettings({ proactivePanelsEnabled: Boolean(checked) })
            }
            aria-label={gt("Open pull requests and changes panels proactively")}
          />
        }
      />
      <PullRequestLinksOpenInAppSetting />
    </SettingsSection>
  );
}

function PullRequestMergeSettings() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const { scope } = useSettingsScope();
  const isProjectScope = scope.kind === "project" || scope.kind === "checkout";
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixedAgentCredits = useScopedSettingsMixed(["removeAgentCreditsOnMerge"]);
  const mixedMergeMethod = useScopedSettingsMixed(["pullRequestMergeMethod"]);

  return (
    <SettingsSection id="pull-request-merging" title={gt("Merging")}>
      <SettingsRow
        serverScoped
        settingKeys={["removeAgentCreditsOnMerge"]}
        mixed={mixedAgentCredits}
        {...searchableSetting("remove-agent-credits-on-merge")}
        description={gt(
          "Remove recognized agent credit lines from merge and squash messages on hosts that support it, keeping human co-authors. Includes auto-merge. Excludes merge queues, stack merges, and existing commits.",
        )}
        resetAction={
          settings.removeAgentCreditsOnMerge ? (
            <SettingResetButton
              ariaLabel={gt("Reset agent credit removal to default")}
              tooltip={gt("Keep agent credits")}
              onClick={() => updateSettings({ removeAgentCreditsOnMerge: false })}
            />
          ) : null
        }
        control={
          <Switch
            aria-label={gt("Remove agent credits when merging")}
            mixed={mixedAgentCredits}
            checked={mixedAgentCredits ? false : settings.removeAgentCreditsOnMerge}
            onCheckedChange={(enabled) => updateSettings({ removeAgentCreditsOnMerge: enabled })}
          />
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["pullRequestMergeMethod"]}
        mixed={mixedMergeMethod}
        {...searchableSetting("pull-request-merge-method")}
        description={
          isProjectScope
            ? gt("Pull requests in this project start with this method.")
            : gt(
                "Pull requests start with this method. Last selected reuses whatever you chose most recently on this device.",
              )
        }
        resetAction={
          settings.pullRequestMergeMethod !== null ? (
            <SettingResetButton
              ariaLabel={gt("Reset default merge method to default")}
              tooltip={gt("Reset to last selected")}
              onClick={() => updateSettings({ pullRequestMergeMethod: null })}
            />
          ) : null
        }
        control={
          <Select
            value={mixedMergeMethod ? null : (settings.pullRequestMergeMethod ?? "last")}
            onValueChange={(value) => {
              if (value === "last") updateSettings({ pullRequestMergeMethod: null });
              else if (value === "merge" || value === "squash" || value === "rebase")
                updateSettings({ pullRequestMergeMethod: value });
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Default pull request merge method")}>
              <SelectValue>
                {(value: string | null) =>
                  value === "merge" || value === "squash" || value === "rebase"
                    ? m(PULL_REQUEST_MERGE_METHOD_LABELS[value])
                    : value === "last"
                      ? gt("Last selected")
                      : gt("Mixed", { $context: "values differ across targets" })
                }
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <SelectItem value="last">
                <T>Last selected</T>
              </SelectItem>
              <SelectItem value="merge">{m(PULL_REQUEST_MERGE_METHOD_LABELS.merge)}</SelectItem>
              <SelectItem value="squash">{m(PULL_REQUEST_MERGE_METHOD_LABELS.squash)}</SelectItem>
              <SelectItem value="rebase">{m(PULL_REQUEST_MERGE_METHOD_LABELS.rebase)}</SelectItem>
            </SelectPopup>
          </Select>
        }
      />
    </SettingsSection>
  );
}

export function PullRequestAppSettings() {
  const { environments } = useEnvironments();
  const primary = usePrimaryEnvironment();
  const sharingEnvironments = [
    ...(primary ? [primary] : []),
    ...environments.filter(
      (entry) => entry.entry.target._tag !== "PrimaryConnectionTarget" && entry.entry.enabled,
    ),
  ].filter((entry) => entry.connection.phase !== "unsupported");

  return (
    <>
      <PullRequestOpeningSettings />
      <PullRequestMergeSettings />
      <SourceControlWritingSettingsSection area="pull-requests" />
      <PullRequestRoutingSettings environments={sharingEnvironments} />
      <PullRequestTemplateSettings />
    </>
  );
}
