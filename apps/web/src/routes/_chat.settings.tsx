/**
 * [INPUT]: The settings route, settings scopes, and device preference state.
 * [OUTPUT]: The settings workspace and the restore action in General's heading.
 * [POS]: Shared settings route for the web and desktop clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import { workspaceAreaProps } from "../lib/workspaceFocus";
import { Outlet, createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { T, useGT } from "gt-react";
import { RotateCcwIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { useSettingsRestore } from "../components/settings/SettingsPanels";

import { WORKSPACE_CARD_CLASS } from "../bottega/sidebar/workspaceFrame";
// bottega: App settings use the same scope and search-target notices.
import { SettingsScopeBoundary } from "../bottega/directory/settings/SettingsScopeBoundary";
import { cn } from "../lib/utils";
import {
  SettingsScopeProvider,
  useSettingsScope,
} from "../components/settings/SettingsScopeContext";
import { SETTINGS_DEVICE_ONLY_PATHS } from "../components/settings/SettingsScopeSentence";
import { SettingsPageHeaderActionProvider } from "../components/settings/settingsLayout";
import { useRenderedSettingsPathname } from "../components/settings/useRenderedSettingsPathname";
import {
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "../components/settings/settingsScopeNavigation";
import { movedSettingsPath } from "../components/settings/settingsSearch";

function RestoreDeviceDefaultsButton({ onRestored }: { onRestored: () => void }) {
  const { hasGeneralChanges, restoreDefaults } = useSettingsRestore(onRestored);
  // bottega: A default General page has no restore action in its heading.
  if (!hasGeneralChanges) return null;
  return (
    <Button size="xs" variant="ghost" onClick={() => void restoreDefaults()}>
      <RotateCcwIcon className="size-3.5" />
      <span className="max-sm:sr-only">
        <T>Restore device defaults</T>
      </span>
    </Button>
  );
}

function SettingsContentLayout() {
  const gt = useGT();
  const contentArea = workspaceAreaProps("settings", 1, gt`Settings content`);
  const pathname = useRenderedSettingsPathname();
  const { search, environment } = useSettingsScope();
  const contentScopeKey =
    pathname === "/settings/diagnostics" ||
    pathname === "/settings/providers" ||
    pathname === "/settings/tools"
      ? environment?.environmentId
      : JSON.stringify(search);
  const [restoreSignal, setRestoreSignal] = useState(0);

  // bottega: Settings is a page beside the sidebar, which shows its sections; see
  // apps/web/src/bottega/sidebar/SidebarSurfaces.tsx. It covers the thread kept mounted behind it.
  return (
    <section
      {...contentArea}
      className={cn(
        "absolute inset-0 z-10 flex min-h-0 min-w-0 flex-col bg-background surface-grain",
        WORKSPACE_CARD_CLASS,
        // bottega: Use a flat frame for the settings workspace.
        "md:[[data-workspace-frame=card]_&]:shadow-none",
      )}
    >
      <SettingsPageHeaderActionProvider
        action={
          pathname === "/settings/general" ? (
            <RestoreDeviceDefaultsButton
              onRestored={() => setRestoreSignal((value) => value + 1)}
            />
          ) : null
        }
      >
        <div key={`${contentScopeKey}:${restoreSignal}`} className="min-h-0 flex flex-1 flex-col">
          <SettingsScopeBoundary pathname={pathname}>
            <Outlet />
          </SettingsScopeBoundary>
        </div>
      </SettingsPageHeaderActionProvider>
    </section>
  );
}

function SettingsRouteLayout() {
  const rawSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const pathname = useRenderedSettingsPathname();
  return (
    <SettingsScopeProvider
      search={rawSearch}
      singleEnvironment={
        pathname === "/settings/providers" ||
        pathname === "/settings/secrets" ||
        pathname === "/settings/tools"
      }
      deviceOnly={SETTINGS_DEVICE_ONLY_PATHS.has(pathname)}
      onChange={(next) => {
        // Send every axis so retain middleware recognizes "all" as an explicit target.
        void navigate({
          // Read at call time: subscribing would hand every scope consumer a new context value on
          // each click. A pending navigation's target wins over the page still on screen.
          to: router.state.location.pathname,
          search: () => ({
            project: next.project,
            machine: next.machine,
            checkout: next.checkout,
          }),
          hash: "",
          resetScroll: false,
        });
      }}
    >
      <SettingsContentLayout />
    </SettingsScopeProvider>
  );
}

export const Route = createFileRoute("/_chat/settings")({
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  beforeLoad: async ({ location }) => {
    if (location.pathname === "/settings") {
      throw redirect({ to: "/settings/general", replace: true });
    }
    const moved = movedSettingsPath(location.pathname, location.hash);
    if (moved) throw redirect({ to: moved, search: true, hash: true, replace: true });
  },
  component: SettingsRouteLayout,
});
