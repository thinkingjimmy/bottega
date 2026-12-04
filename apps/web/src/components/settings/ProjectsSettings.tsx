import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { LayersIcon } from "lucide-react";

// bottega: Import into the selected environment without leaving Settings.
import { ProjectImportDialog } from "../../bottega/projectImport/ProjectImportDialog";
import { Button } from "../ui/button";
import { ProjectActionsSettings } from "./ProjectActionsSettings";
import { ProjectSettingsPanel } from "./ProjectSettingsPanel";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsScopeNotice } from "./SettingsScopeNotice";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { ALL_ENVIRONMENTS_VALUE, selectEnvironmentAxis } from "./settingsScopeAxis";

export function ProjectsSettings() {
  const gt = useGT();
  const { search: value, scope, selectScope, environment } = useSettingsScope();
  const unavailable =
    scope.kind === "unavailable" ? (
      <SettingsPageContainer>
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">{scope.message}</p>
          {value.machine || value.checkout ? (
            <Button
              variant="outline"
              size="xs"
              onClick={() => selectScope(selectEnvironmentAxis(value, ALL_ENVIRONMENTS_VALUE))}
            >
              <LayersIcon />
              <T>Show all environments</T>
            </Button>
          ) : null}
        </div>
      </SettingsPageContainer>
    ) : null;
  // Keep the panel mounted so it can follow members when regrouping changes the project key.
  const projectScope =
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    (scope.kind === "unavailable" &&
      (scope.reason === "project-missing" || scope.reason === "checkout-missing"));
  const importProjectsTitle = gt`Import projects and their threads`;
  if (value.project && projectScope) {
    return (
      <ProjectSettingsPanel
        projectKey={value.project}
        environmentId={value.machine ? EnvironmentId.make(value.machine) : null}
        checkoutKey={value.checkout ?? null}
        unavailable={unavailable}
      />
    );
  }
  if (unavailable) return unavailable;
  return (
    <SettingsPageContainer className="gap-6">
      {/* bottega: The history-import policy also applies when reopening the importer from Settings. */}
      {!isHidden("history-import") && environment ? (
        <SettingsSection title={importProjectsTitle} hideTitle>
          <SettingsRow
            title={importProjectsTitle}
            description={environment.label}
            control={
              <ProjectImportDialog
                key={environment.environmentId}
                environmentId={environment.environmentId}
                environmentLabel={environment.label}
              />
            }
          />
        </SettingsSection>
      ) : null}
      <ProjectActionsSettings />
      <SettingsScopeNotice inline target="project">
        {gt`Choose a project to manage its name, icon, checkouts and actions.`}
      </SettingsScopeNotice>
    </SettingsPageContainer>
  );
}
