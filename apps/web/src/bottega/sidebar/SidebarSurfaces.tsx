/**
 * [INPUT]: The current route, the thread and settings sidebars, settings Back actions, and the shortcut dispatcher.
 * [OUTPUT]: Provides SidebarSurfaces (the thread list, or the settings navigation while Settings is open) and isSettingsPage.
 * [POS]: apps/web/src/bottega/sidebar's sidebar switch; Settings replaces the thread list in place instead of opening a modal.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useLocation } from "@tanstack/react-router";
import { T } from "gt-react";
import { useContext, useEffect, type ReactNode } from "react";

import { SettingsSidebarNav } from "~/components/settings/SettingsSidebarNav";
import { SidebarChromeHeader } from "~/components/sidebar/SidebarChrome";
import { useCloseAppModal } from "~/components/sidebar/mainAppLocation";
import {
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "~/components/ui/sidebar";
import { isElectron } from "~/env";
import { registerCommands } from "~/shortcuts/dispatcher";
import { SettingsBackActionContext } from "./SettingsBackAction";
import { SidebarBackIcon } from "./SidebarRowIcons";

export function isSettingsPage(pathname: string) {
  return pathname === "/settings" || pathname.startsWith("/settings/");
}

// A key meant for an open layer or a key recorder is that layer's to handle.
const ESCAPE_OWNERS =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-keybinding-capture]';

function SettingsSidebar({ pathname }: { pathname: string }) {
  const closeSettings = useCloseAppModal();
  const actionRef = useContext(SettingsBackActionContext);
  const { isMobile, setOpenMobile } = useSidebar();
  function goBack() {
    const action = actionRef?.current;
    if (action) {
      if (isMobile) setOpenMobile(false);
      action();
    } else {
      void closeSettings();
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers Escape for Settings navigation
  useEffect(
    () =>
      registerCommands(
        {},
        {
          observe: (event, consumed) => {
            if (consumed || event.repeat || event.isComposing || event.key !== "Escape") return;
            if (event.target instanceof Element && event.target.closest(ESCAPE_OWNERS)) return;
            event.preventDefault();
            goBack();
          },
        },
      ),
    [goBack],
  );

  return (
    <>
      <SidebarChromeHeader isElectron={isElectron} />
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={goBack}>
              <SidebarBackIcon />
              <span>
                <T>Back</T>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SettingsSidebarNav pathname={pathname} />
    </>
  );
}

/** Keeps the thread list mounted while Settings borrows the sidebar, so it returns as it was left. */
export function SidebarSurfaces({ children }: { children: ReactNode }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const settingsOpen = isSettingsPage(pathname);
  return (
    <>
      <div className={settingsOpen ? "hidden" : "contents"}>{children}</div>
      {settingsOpen ? <SettingsSidebar pathname={pathname} /> : null}
    </>
  );
}
