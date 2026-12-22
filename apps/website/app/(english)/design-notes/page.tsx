/**
 * [INPUT]: English design notes and the shared page metadata builder.
 * [OUTPUT]: Renders the unprefixed English design notes at /design-notes/.
 * [POS]: English and x-default route for the design notes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { DesignNotesPageView, designNotesMetadata } from "@/components/pages/design-notes-page";
import { buildMetadata } from "@/lib/i18n/metadata";

export const metadata = buildMetadata(designNotesMetadata("en"));

export default function EnglishDesignNotesPage() {
  return <DesignNotesPageView locale="en" />;
}
