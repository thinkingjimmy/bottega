/**
 * [INPUT]: Optimistic device preferences and shared sidebar templates.
 * [OUTPUT]: Active sidebar scope, selection and atomic row edits.
 * [POS]: The boundary between native preference storage and shared templates.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  sidebarOrganization,
  saveSidebarRows,
  readSidebarRows,
  detectSidebarRowPreset,
} from "@t3tools/client-runtime/bottega/sidebar-templates";
import {
  sidebarRowLayoutEditedAt,
  type SidebarRowLayout,
} from "@t3tools/client-runtime/thread-row-layout";
import type { Preferences } from "../../../persistence/mobile-preferences";

export function mobileSidebarInput(p: Preferences) {
  return {
    mobile: true,
    folders: p.boringSidebarEnabled === true,
    stored: p.threadRowLayout ?? {},
    profiles: p.sidebarRowProfiles ?? {},
  };
}
/** Android hides a single computer only until the user specifies a layout. */
export function hasMobileSidebarTemplate(p: Preferences) {
  const { folders, profiles, stored } = mobileSidebarInput(p);
  const active = folders ? (profiles.folders ?? stored) : stored;
  return Object.keys(active).length > 0;
}

export function mobileSidebarSelection(p: Preferences) {
  const input = mobileSidebarInput(p);
  const layout = readSidebarRows(input);
  const preset = detectSidebarRowPreset(layout, input);
  const organization = sidebarOrganization(input.folders, p.workingShelfEnabled !== false);
  return { input, layout, preset, organization };
}
export function mobileSidebarPatch(
  p: Preferences,
  next: SidebarRowLayout,
  reset = false,
): Partial<Preferences> {
  const { stored, profiles } = saveSidebarRows(mobileSidebarInput(p), next, reset);
  return {
    threadRowLayout: stored,
    sidebarRowProfiles: profiles,
    threadRowLayoutSetAt: sidebarRowLayoutEditedAt(
      p.threadRowLayoutSetAt ?? "",
      new Date().toISOString(),
    ),
  };
}
