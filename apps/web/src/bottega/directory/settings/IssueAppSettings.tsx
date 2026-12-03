/**
 * [INPUT]: The selected settings scope, issue trackers, and source control settings.
 * [OUTPUT]: Repository, Git host, issue tracker, and writing settings in page order.
 * [POS]: Settings sections shown by the Issues App.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { IssueTrackerSettings } from "~/components/settings/IssueTrackerSettings";
import { useSettingsScope } from "~/components/settings/SettingsScopeContext";
import { SourceControlSettingsSections } from "~/components/settings/SourceControlSettings";
import { SourceControlWritingSettingsSection } from "~/components/settings/SourceControlWritingSettings";
import { SettingsSection } from "~/components/settings/settingsLayout";

export function IssueAppSettings() {
  const { environment, scope } = useSettingsScope();
  const gt = useGT();

  return (
    <>
      <SourceControlSettingsSections />
      {environment ? (
        <IssueTrackerSettings
          key={environment.environmentId}
          environmentId={environment.environmentId}
          environmentLabel={scope.environmentIds.length > 1 ? environment.label : undefined}
        />
      ) : (
        <SettingsSection id="issue-trackers" title={gt("Issue trackers")}>
          <p className="px-4 py-3 text-sm text-muted-foreground">
            <T>Connect an environment to manage its issue trackers.</T>
          </p>
        </SettingsSection>
      )}
      <SourceControlWritingSettingsSection />
    </>
  );
}
