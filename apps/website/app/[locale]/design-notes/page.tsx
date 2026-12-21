/**
 * [INPUT]: Static locale params, localized design notes, and the shared page metadata builder.
 * [OUTPUT]: Renders the locale-prefixed design notes and their localized metadata.
 * [POS]: Non-English routes for the design notes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { DesignNotesPageView, designNotesMetadata } from "@/components/pages/design-notes-page";
import { parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  return locale ? buildMetadata(designNotesMetadata(locale)) : {};
}

export default async function LocalizedDesignNotesPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return <DesignNotesPageView locale={locale} />;
}
