/**
 * [INPUT]: The current scope menus and the action that opens the Settings project list.
 * [OUTPUT]: The project detail heading, its trigger-size hook, and project, environment, and checkout selectors.
 * [POS]: Page-level navigation for a selected project in Settings.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, useGT, Var } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { createContext, type ReactNode, use } from "react";

import type { ButtonSize } from "../../components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../components/ui/tooltip";
import { isElectron } from "../../env";
import { cn } from "../../lib/utils";

const ProjectSettingsScopeTriggerSizeContext = createContext<ButtonSize>("sm");

/** Button size for Settings scope triggers ("lg" in ProjectSettingsHeading, "sm" elsewhere). */
export const useProjectSettingsScopeTriggerSize = () => use(ProjectSettingsScopeTriggerSizeContext);

export function ProjectSettingsHeading({
  project,
  environment,
  checkout,
  hasEnvironment,
  onShowProjects,
}: {
  project: ReactNode;
  environment: ReactNode;
  checkout: ReactNode;
  hasEnvironment: boolean;
  onShowProjects: () => void;
}) {
  const gt = useGT();
  const scopeClass = "flex min-w-0 max-w-full items-center gap-1.5 text-sm text-muted-foreground";
  return (
    <ProjectSettingsScopeTriggerSizeContext value="lg">
      <header
        className={cn(
          "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2 [&_button[aria-haspopup]]:shrink",
          isElectron && "drag-region",
        )}
      >
        <h1 className="flex min-w-0 max-w-full items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  className="shrink-0 cursor-pointer rounded-sm underline decoration-muted-foreground/35 decoration-1 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11"
                />
              }
              onClick={onShowProjects}
            >
              {gt`Projects`}
            </TooltipTrigger>
            <TooltipPopup role="tooltip">{gt`Back to project list`}</TooltipPopup>
          </Tooltip>
          <ChevronRightIcon
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
          />
          {project}
        </h1>
        <span className={scopeClass}>
          {hasEnvironment ? (
            <T context="project settings heading">
              on <Var>{environment}</Var>
            </T>
          ) : (
            <T context="project settings heading">
              across <Var>{environment}</Var>
            </T>
          )}
        </span>
        {checkout && (
          <span className={scopeClass}>
            <T context="project settings heading">
              in <Var>{checkout}</Var>
            </T>
          </span>
        )}
      </header>
    </ProjectSettingsScopeTriggerSizeContext>
  );
}
