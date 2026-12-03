/**
 * [INPUT]: An existing source control settings URL.
 * [OUTPUT]: A route for the parent Settings layout to redirect.
 * [POS]: Prior address of the source control settings in the Issues App.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";

// bottega: The parent route redirects old settings URLs and their search targets.
export const Route = createFileRoute("/_chat/settings/source-control")({});
