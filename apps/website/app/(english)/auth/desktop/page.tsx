/**
 * [INPUT]: Uses DesktopAuthReturnPage and non-indexed page metadata.
 * [OUTPUT]: Statically exports /auth/desktop/ for desktop OAuth browser return handoff.
 * [POS]: Utility return route excluded from sitemap and search indexing.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Metadata } from "next";
import { DesktopAuthReturnPage } from "@/components/pages/desktop-auth-return-page";

export const metadata: Metadata = {
  title: "Signed in · Bottega",
  description: "Return to Bottega Desktop after signing in.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function DesktopAuthReturnRoute() {
  return <DesktopAuthReturnPage />;
}
