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

/** Saving the other layout or empty-row preference can also serialize the default template. */
export function hasMobileSidebarTemplate(p: Preferences) {
  const key = p.boringSidebarEnabled ? "explicitFolders" : "explicitInbox";
  return p.sidebarRowProfiles?.[key] === true;
}

export function mobileSidebarSelection(p: Preferences) {
  const input = mobileSidebarInput(p);
  const layout = readSidebarRows(input);
  const preset = detectSidebarRowPreset(layout, input);
  const organization = sidebarOrganization(input.folders, p.workingShelfEnabled !== false);
  return { input, layout, preset, organization };
}

export type MobileSidebarEdit = "template" | "emptyRows" | "reset";

export function mobileSidebarPatch(
  p: Preferences,
  next: SidebarRowLayout,
  edit: MobileSidebarEdit = "template",
): Partial<Preferences> {
  const input = mobileSidebarInput(p);
  const { stored, profiles } = saveSidebarRows(input, next, edit === "reset");
  const key = input.folders ? "explicitFolders" : "explicitInbox";
  return {
    threadRowLayout: stored,
    sidebarRowProfiles:
      edit === "emptyRows" ? profiles : { ...profiles, [key]: edit === "template" },
    threadRowLayoutSetAt: sidebarRowLayoutEditedAt(
      p.threadRowLayoutSetAt ?? "",
      new Date().toISOString(),
    ),
  };
}
