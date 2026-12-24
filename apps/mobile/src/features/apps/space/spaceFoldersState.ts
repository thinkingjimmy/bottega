/**
 * [INPUT]: Active Space drill-down location, parent back label, and optional current user subfolder menu actions.
 * [OUTPUT]: Shared reactive atom bridging SpaceScreen drill-down state to native iOS/Android workspace headers.
 * [POS]: Lets WorkspaceRootScreen, IosSpaceSplitSidebar, and AndroidSpacePane render native back headers and subfolder menus without duplicating chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Atom from "effect/reactivity/Atom";

import type { AppBarMenuItem } from "../../../components/ui/AppBar.types";
import { appAtomRegistry } from "../../../state/atom-registry";
import type { SpaceLocation } from "./spaceTypes";

export interface SpaceDrilldownHeaderState {
  readonly locationKey: string;
  readonly backLabel: string;
  readonly onBack: () => void;
  readonly folderMenuTitle?: string;
  readonly folderMenuItems?: ReadonlyArray<AppBarMenuItem>;
}

/** Active drill-down navigation location shared across compact and split Space views. */
export const spaceLocationAtom = Atom.make<SpaceLocation>({ kind: "home" }).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:space:location"),
);

/** Last-used project key (real project key or PERSONAL_PROJECT_KEY) for Home creation defaults. */
export const spaceLastUsedProjectKeyAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:space:last-used-project-key"),
);

/** Active native header override published while SpaceScreen is drilled into a Project or Subfolder. */
export const spaceDrilldownHeaderAtom = Atom.make<SpaceDrilldownHeaderState | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:space:drilldown-header"),
);

export function setSpaceLocation(next: SpaceLocation): void {
  appAtomRegistry.set(spaceLocationAtom, next);
}

export function setSpaceLastUsedProjectKey(projectKey: string | null): void {
  appAtomRegistry.set(spaceLastUsedProjectKeyAtom, projectKey);
}

export function publishSpaceDrilldownHeader(next: SpaceDrilldownHeaderState | null): void {
  appAtomRegistry.set(spaceDrilldownHeaderAtom, next);
}
