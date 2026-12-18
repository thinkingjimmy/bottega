/**
 * [INPUT]: zustand and the scoped thread key of a right panel.
 * [OUTPUT]: useAppPanelRoutes, the in-memory route each panel App last reported, and appPanelRouteKey.
 * [POS]: The panel route store of apps/routes. Lets the panel tab menu act on the App's current route. AppPage writes it; the App menu in appNavigation reads it.
 * [PROTOCOL]: Update this header when making changes.
 */

import { create } from "zustand";

interface AppPanelRoutesState {
  readonly routes: Readonly<Record<string, string>>;
  readonly report: (key: string, route: string) => void;
  readonly clear: (key: string) => void;
}

export const appPanelRouteKey = (threadKey: string, surfaceId: string) =>
  `${threadKey}\n${surfaceId}`;

export const useAppPanelRoutes = create<AppPanelRoutesState>()((set) => ({
  routes: {},
  report: (key, route) =>
    set((state) =>
      state.routes[key] === route ? state : { routes: { ...state.routes, [key]: route } },
    ),
  clear: (key) =>
    set((state) => {
      if (!(key in state.routes)) return state;
      const next = { ...state.routes };
      delete next[key];
      return { routes: next };
    }),
}));
