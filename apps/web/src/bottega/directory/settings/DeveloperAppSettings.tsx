/**
 * [INPUT]: A developer App entry, its settings scope, the route's settings sections, and the App's history entry.
 * [OUTPUT]: The App settings page with a return to the App or its directory listing.
 * [POS]: Shared shell for PR and Issue settings under the App directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { SettingsScopeProvider } from "~/components/settings/SettingsScopeContext";
import type { SettingsScopeSearch } from "~/components/settings/settingsScope";
import { SettingsPageContainer } from "~/components/settings/settingsLayout";
import { SidebarInset } from "~/components/ui/sidebar";
import { isElectron } from "~/env";
import { builtinEntries } from "../AppDirectory";
import type { DevEntry } from "../directorySettings";
import { SettingsScopeBoundary } from "./SettingsScopeBoundary";
import { developerAppSettingsPaths } from "./paths";

export function DeveloperAppSettings({
  entry,
  search,
  children,
}: {
  entry: DevEntry;
  search: SettingsScopeSearch;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const path = developerAppSettingsPaths[entry];
  const stepsBack = useLocation({
    select: ({ state }) => {
      const origin = state.developerAppSettingsOrigin;
      return origin?.entry === entry ? state.__TSR_index - origin.historyIndex : 0;
    },
  });
  const backClassName =
    "[-webkit-app-region:no-drag] flex cursor-pointer items-center gap-1 text-sm text-muted-foreground hover:text-foreground";
  const backLabel = (
    <>
      <ChevronLeft aria-hidden className="size-4" />
      {builtinEntries[entry].title}
    </>
  );
  return (
    <SidebarInset>
      <WorkspacePageHeader electron={isElectron}>
        {stepsBack > 0 ? (
          <button
            type="button"
            className={backClassName}
            onClick={() => router.history.go(-stepsBack)}
          >
            {backLabel}
          </button>
        ) : (
          <Link to="/apps/catalog/$entry" params={{ entry }} className={backClassName}>
            {backLabel}
          </Link>
        )}
      </WorkspacePageHeader>
      <main className="flex min-h-0 flex-1 flex-col">
        <SettingsScopeProvider
          search={search}
          onChange={(next) => {
            void navigate({
              to: path,
              search: () => ({
                project: next.project,
                machine: next.machine,
                checkout: next.checkout,
              }),
              hash: "",
              state: true,
              resetScroll: false,
            });
          }}
        >
          <SettingsScopeBoundary pathname={path}>
            <SettingsPageContainer className="pt-4 max-md:pt-4 [[data-sidebar-state=collapsed]_&]:pt-4">
              {children}
            </SettingsPageContainer>
          </SettingsScopeBoundary>
        </SettingsScopeProvider>
      </main>
    </SidebarInset>
  );
}
