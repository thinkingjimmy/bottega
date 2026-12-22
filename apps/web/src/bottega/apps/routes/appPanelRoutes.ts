/**
 * [INPUT]: zustand and the scoped thread key of a right panel.
 * [OUTPUT]: useAppPanelRoutes, the in-memory route each panel App last reported, and appPanelRouteKey.
 * [POS]: The panel route store of apps/routes. Lets the panel tab menu act on the App's current route. AppPage writes it; the App menu in appNavigation reads it.
 * [PROTOCOL]: Update this header when making changes.
 */

import { create } from "zustand";

interface AppPanelRoutesState {
  readonly routes: Readonly<Record<string, string>>;
  readonly revisions?: Readonly<Record<string, number>> | undefined;
  readonly report: (key: string, route: string, revision?: number) => void;
  readonly clear: (key: string) => void;
}

export const appPanelRouteKey = (threadKey: string, surfaceId: string) =>
  `${threadKey}\n${surfaceId}`;

export const useAppPanelRoutes = create<AppPanelRoutesState>()((set) => ({
  routes: {},
  revisions: {},
  report: (key, route, revision = 0) =>
    set((state) => {
      const revisions = state.revisions ?? {};
      if (state.routes[key] === route && revisions[key] === revision) return state;
      return {
        routes: { ...state.routes, [key]: route },
        revisions: { ...revisions, [key]: revision },
      };
    }),
  clear: (key) =>
    set((state) => {
      const revisions = state.revisions ?? {};
      if (!(key in state.routes) && !(key in revisions)) return state;
      const nextRoutes = { ...state.routes };
      const nextRevisions = { ...revisions };
      delete nextRoutes[key];
      delete nextRevisions[key];
      return { routes: nextRoutes, revisions: nextRevisions };
    }),
}));
