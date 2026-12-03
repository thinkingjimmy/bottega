/**
 * [INPUT]: Workspace environments, projects, and filter selections.
 * [OUTPUT]: The environment list and menu choices for thread filters.
 * [POS]: Shares the thread-list filter actions across mobile layouts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import { msg } from "gt-react-native";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import { m, type MessageResolver } from "../../i18n/messages";
import type { WorkspaceEnvironment } from "../../state/workspaceModel";

export interface HomeListFilterMenuEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export function homeListFilterEnvironments(environments: ReadonlyArray<WorkspaceEnvironment>) {
  return Arr.sort(
    environments
      .filter((environment) => environment.isEnabled)
      .map((environment) => ({
        environmentId: environment.environmentId,
        label: environment.environmentLabel,
        connectionState: environment.connectionState,
      })),
    Order.mapInput(Order.String, (environment: { readonly label: string }) => environment.label),
  );
}

export interface HomeListFilterMenuProject {
  readonly key: string;
  readonly label: string;
}

type ProjectFilterInput = {
  readonly projects: ReadonlyArray<HomeListFilterMenuProject>;
  readonly selectedProjectKey: string | null;
  readonly onProjectChange: (projectKey: string | null) => void;
};

export type HomeProjectFilterChoice = Extract<AppBarMenuItem, { readonly onPress: () => void }>;

export function buildHomeProjectFilterChoices(
  props: ProjectFilterInput,
  resolve: MessageResolver = m,
): HomeProjectFilterChoice[] {
  if (props.projects.length === 0) return [];
  return [
    {
      id: "project:all",
      title: resolve(msg("All projects")),
      subtitle: resolve(msg("Show threads from every project")),
      selected: props.selectedProjectKey === null,
      onPress: () => props.onProjectChange(null),
    },
    ...props.projects.map((project) => ({
      id: `project:${project.key}`,
      title: project.label,
      selected: props.selectedProjectKey === project.key,
      onPress: () => props.onProjectChange(project.key),
    })),
  ];
}

export function buildHomeListFilterMenuItems(
  props: ProjectFilterInput & {
    readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
    readonly selectedEnvironmentId: EnvironmentId | null;
    readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
  },
  resolve: MessageResolver = m,
): AppBarMenuItem[] {
  const items: AppBarMenuItem[] = [
    {
      id: "environment",
      title: resolve(msg("Environment", { $context: "filter menu heading" })),
      items: [
        {
          id: "environment:all",
          title: resolve(msg("All environments")),
          subtitle: resolve(msg("Show threads from every environment")),
          selected: props.selectedEnvironmentId === null,
          onPress: () => props.onEnvironmentChange(null),
        },
        ...props.environments.map((environment) => ({
          id: `environment:${environment.environmentId}`,
          title: environment.label,
          selected: props.selectedEnvironmentId === environment.environmentId,
          onPress: () => props.onEnvironmentChange(environment.environmentId),
        })),
      ],
    },
  ];

  const projectChoices = buildHomeProjectFilterChoices(props, resolve);
  if (projectChoices.length > 0) {
    items.push({
      id: "project",
      title: resolve(msg("Project", { $context: "filter menu heading" })),
      items: projectChoices,
    });
  }

  return items;
}
