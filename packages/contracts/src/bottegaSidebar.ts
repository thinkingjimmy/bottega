/**
 * [INPUT]: Effect Schema and stored sidebar row tokens.
 * [OUTPUT]: Sidebar template profiles and their device-local mobile selection flags.
 * [POS]: Shared contracts imported by settings and re-exported from bottega.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";

const StoredRows = Schema.Record(Schema.String, Schema.Array(Schema.String));

/** Folder rows and the last custom template for each organization. */
export const SidebarRowProfiles = Schema.Struct({
  folders: Schema.optionalKey(StoredRows),
  customFolders: Schema.optionalKey(StoredRows),
  customInbox: Schema.optionalKey(StoredRows),
});
export type SidebarRowProfiles = typeof SidebarRowProfiles.Type;

/** Android distinguishes a selected template from the automatic single-computer layout. */
export const MobileSidebarRowProfiles = Schema.Struct({
  ...SidebarRowProfiles.fields,
  explicitInbox: Schema.optionalKey(Schema.Boolean),
  explicitFolders: Schema.optionalKey(Schema.Boolean),
});
export type MobileSidebarRowProfiles = typeof MobileSidebarRowProfiles.Type;
