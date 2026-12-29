/**
 * [INPUT]: An installed App's identity, owning computer and available actions.
 * [OUTPUT]: Shared directory card, App glyph and source information menu.
 * [POS]: Used for project packages and Space-backed Apps.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { InstalledAppSummary, InstalledProjectSummary } from "@t3tools/contracts/bottega";
import { WRITE_APP_SOURCE, X_APP_SOURCE } from "@t3tools/shared/bottega/appInstallLinks";
import { T, useGT } from "gt-react";
import { AppWindowIcon, GlobeIcon, LaptopIcon, MonitorIcon, NotebookPenIcon } from "lucide-react";
import { Children, type ReactNode } from "react";
import { MenuGroup, MenuGroupLabel, MenuSeparator } from "~/components/ui/menu";
import { Tooltip, TooltipTrigger, TooltipPopup } from "~/components/ui/tooltip";
import { AppListingIcon } from "../directory/AppListing";
import { AppActionsMenu } from "./AppActionsMenu";

type Installed = InstalledAppSummary | InstalledProjectSummary;

export function InstalledAppIcon({ app }: { app: Installed }) {
  const write = app.packageId === WRITE_APP_SOURCE.packageId;
  return (
    <AppListingIcon
      size="sm"
      icon={
        write ? NotebookPenIcon : "icon" in app && app.icon === "globe" ? GlobeIcon : AppWindowIcon
      }
      tone={write ? "border-[#2d579d] bg-[#315eaa]" : "border-neutral-700 bg-neutral-800"}
    />
  );
}

function AppDescription({ app }: { app: Installed }) {
  if (app.packageId === WRITE_APP_SOURCE.packageId) return <T>Write and review MDX tutorials.</T>;
  if (app.packageId === X_APP_SOURCE.packageId) return <T>Browse X and search your history.</T>;
  return "description" in app ? app.description : app.repo;
}

export function InstalledAppCard({
  app,
  computer,
  subtitle,
  action,
  children,
}: {
  app: Installed;
  computer?: string | null | undefined;
  subtitle?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const gt = useGT();
  return (
    <div className="relative flex h-full min-w-0 items-center gap-3 rounded-lg border border-border bg-card p-3 text-sm">
      <InstalledAppIcon app={app} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-medium" dir="auto">
            {app.name}
          </span>
          <span
            className="max-w-28 shrink-0 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground"
            dir="ltr"
          >
            v{app.version}
          </span>
          {"kind" in app ? (
            <Tooltip>
              <TooltipTrigger render={<span className="shrink-0 text-muted-foreground" />}>
                <MonitorIcon className="size-3.5" aria-hidden />
                <span className="sr-only">
                  <T>Desktop only</T>
                </span>
              </TooltipTrigger>
              <TooltipPopup>{gt`Desktop only`}</TooltipPopup>
            </Tooltip>
          ) : null}
        </div>
        <div className="min-w-0 truncate text-xs text-muted-foreground">
          {subtitle ?? <AppDescription app={app} />}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {action}
        <AppActionsMenu name={app.name}>
          <MenuGroup>
            <MenuGroupLabel className="max-w-64">
              <span className="block truncate" dir="ltr">
                {app.repo ?? app.packageId}
              </span>
              {computer ? (
                <span className="flex items-center gap-1.5">
                  <LaptopIcon className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate" dir="auto">
                    {computer}
                  </span>
                </span>
              ) : null}
            </MenuGroupLabel>
          </MenuGroup>
          {Children.toArray(children).length ? <MenuSeparator /> : null}
          {children}
        </AppActionsMenu>
      </div>
    </div>
  );
}
