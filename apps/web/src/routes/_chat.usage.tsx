/**
 * [INPUT]: The Usage settings path.
 * [OUTPUT]: A redirect from /usage to Settings.
 * [POS]: Routes older Usage links to the Settings page.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createFileRoute, redirect } from "@tanstack/react-router";

import { USAGE_SETTINGS_PATH } from "../bottega/usage/settings";

export const Route = createFileRoute("/_chat/usage")({
  // bottega: Open Usage in Settings from existing links.
  beforeLoad: () => {
    throw redirect({ to: USAGE_SETTINGS_PATH, replace: true });
  },
});
