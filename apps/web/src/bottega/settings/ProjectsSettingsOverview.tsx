/**
 * [INPUT]: The settings scope, project groups, command palette trigger, and in-place project importer.
 * [OUTPUT]: ProjectsSettingsOverview for the Projects settings overview.
 * [POS]: Renders project actions in the page heading across all overview states and shows an in-card empty row when no projects match.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { T, useGT } from "gt-react";
import { DownloadIcon, FolderPlusIcon, LayersIcon } from "lucide-react";

import { openCommandPalette } from "../../commandPaletteBus";
import { ProjectActionsSettings } from "../../components/settings/ProjectActionsSettings";
import { useSettingsScope } from "../../components/settings/SettingsScopeContext";
import { SettingsScopeNotice } from "../../components/settings/SettingsScopeNotice";
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../../components/settings/settingsLayout";
import {
  ALL_ENVIRONMENTS_VALUE,
  projectScopeMenuGroups,
  selectEnvironmentAxis,
} from "../../components/settings/settingsScopeAxis";
import { Button } from "../../components/ui/button";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { textDirection } from "../../textDirection";
import { ProjectImportDialog } from "../projectImport/ProjectImportDialog";

/** Heading-row actions for Projects settings: secondary Import plus primary Add project. */
function ProjectsSettingsHeaderActions() {
  const gt = useGT();
  const { environment, environments } = useSettingsScope();
  const hideImport = isHidden("history-import");
  const offlineLabel = environments.length === 1 ? environments[0]?.label : undefined;
  return (
    <>
      {hideImport ? null : environment ? (
        <ProjectImportDialog
          key={environment.environmentId}
          environmentId={environment.environmentId}
          environmentLabel={environment.label}
        />
      ) : (
        <SharedTooltipTrigger
          side="bottom"
          disabled={false}
          render={
            <Button
              size="sm"
              variant="outline"
              aria-disabled="true"
              onClick={(event) => event.preventDefault()}
            />
          }
          label={
            <span className="flex flex-col gap-0.5">
              <span>{gt`Connect an environment to import projects.`}</span>
              {offlineLabel ? (
                <span className="text-muted-foreground" dir={textDirection(offlineLabel)}>
                  {offlineLabel}
                </span>
              ) : null}
            </span>
          }
        >
          <DownloadIcon aria-hidden />
          {gt({ context: "verb, import projects" })`Import`}
        </SharedTooltipTrigger>
      )}
      <Button
        size="sm"
        variant="default"
        onClick={() => openCommandPalette({ open: "add-project" })}
      >
        <FolderPlusIcon aria-hidden />
        <T>Add project</T>
      </Button>
    </>
  );
}

/** Projects overview: header actions + project list card (or in-card empty row) + default actions. */
export function ProjectsSettingsOverview() {
  const gt = useGT();
  const { search: value, selectScope, groups } = useSettingsScope();
  const visibleGroups = projectScopeMenuGroups(groups, value);
  const hasProjects = visibleGroups.length > 0;
  const isFilteredEmpty = !hasProjects && groups.length > 0;
  const hideImport = isHidden("history-import");

  return (
    <SettingsPageContainer className="gap-6" headerAction={<ProjectsSettingsHeaderActions />}>
      <SettingsSection title={gt`Your projects`} variant={hasProjects ? "plain" : "grouped"}>
        {hasProjects ? (
          <SettingsScopeNotice inline target="project" />
        ) : (
          <SettingsRow
            title={isFilteredEmpty ? gt`No projects in this environment` : gt`No projects yet`}
            description={
              isFilteredEmpty
                ? hideImport
                  ? gt`Add a project here, or switch back to all environments.`
                  : gt`Add or import a project here, or switch back to all environments.`
                : hideImport
                  ? gt`Add a project to manage its name, icon, checkouts and actions.`
                  : gt`Add a project or import existing ones to manage their name, icon, checkouts and actions.`
            }
            control={
              isFilteredEmpty ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => selectScope(selectEnvironmentAxis(value, ALL_ENVIRONMENTS_VALUE))}
                >
                  <LayersIcon aria-hidden />
                  <T>Show all environments</T>
                </Button>
              ) : null
            }
          />
        )}
      </SettingsSection>
      <ProjectActionsSettings />
    </SettingsPageContainer>
  );
}
