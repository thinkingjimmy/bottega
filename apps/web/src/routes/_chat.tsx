// bottega: Keep the installed App guest in a stable DOM position between workspace routes.
import { InstalledAppHost } from "~/bottega/apps/InstalledAppHost";
// bottega: Groups own their canvas and survive member navigation.
import { GroupWorkspaceRoute } from "~/bottega/panel/GroupWorkspaceRoute";
import { Outlet, createFileRoute, redirect, useLocation } from "@tanstack/react-router";

import { isSettingsPage } from "../bottega/sidebar/SidebarSurfaces";
import { ThreadRouteView } from "../components/ThreadRouteView";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { SidebarInset } from "../components/ui/sidebar";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { retainThreadFindForRoute } from "../components/chat/threadFindStore";
import { ThreadLinkPrompt } from "../components/promptLinks/ThreadLinkPrompt";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";

function ChatRouteLayout() {
  // Render both routes here so draft promotion keeps the same ChatView mounted.
  const { shownTarget, shownGroupId, modalOpen } = useShownThreadRouteTarget();
  // bottega: Settings is a page over the kept thread, not a modal. The wrapper is always
  // rendered so the thread keeps its place in the tree; it only lays out while Settings is open.
  // The thread stays laid out but invisible, so its fixed controls cannot show through and it
  // does not re-measure when Settings closes.
  const settingsOpen = useLocation({ select: (location) => isSettingsPage(location.pathname) });
  return (
    <>
      {shownTarget?.kind === "server" && !modalOpen ? (
        <ThreadLinkPrompt threadRef={shownTarget.threadRef} />
      ) : null}
      <div
        className={
          settingsOpen
            ? "relative flex h-dvh md:[[data-workspace-top-tabs=true]_&]:h-full min-w-0 flex-1 *:data-[slot=sidebar-inset]:invisible"
            : "contents"
        }
      >
        {/* bottega: A focused thread is a command target only. */}
        {shownGroupId ? (
          <GroupWorkspaceRoute key={shownGroupId} groupId={shownGroupId} background={modalOpen} />
        ) : shownTarget ? (
          <ThreadRouteView target={shownTarget} background={modalOpen} />
        ) : modalOpen ? (
          <SidebarInset className="h-dvh" />
        ) : (
          <Outlet />
        )}
        {modalOpen ? <Outlet /> : null}
        {/* bottega: Keep the desktop browser alive when the outlet changes. */}
        <InstalledAppHost />
      </div>
      <GlobalVoiceInputIndicator hidden={modalOpen && !settingsOpen} />
    </>
  );
}

export const Route = createFileRoute("/_chat")({
  beforeLoad: async ({ context, location }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
    return { appModalPage: isAppModalPage(location.pathname) };
  },
  component: ChatRouteLayout,
  // Every match carries the whole location's params, so this layout sees the thread route's too.
  onEnter: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onStay: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onLeave: () => retainThreadFindForRoute({ modalPage: false, threadRef: null }),
});

function retainThreadFindForRouteMatch(
  modalPage: boolean,
  params: Partial<Record<"environmentId" | "threadId", string>>,
) {
  const target = resolveThreadRouteTarget(params);
  retainThreadFindForRoute({
    modalPage,
    threadRef: target?.kind === "server" ? target.threadRef : null,
  });
}
