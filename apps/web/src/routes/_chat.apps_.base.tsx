/**
 * [INPUT]: Legacy /apps/base route navigation.
 * [OUTPUT]: Redirects /apps/base to /apps/space.
 * [POS]: Keeps older Base workspace links working after Space replaces Base in the directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute, Navigate } from "@tanstack/react-router";

function RedirectToSpace() {
  return <Navigate to="/apps/space" replace />;
}

export const Route = createFileRoute("/_chat/apps_/base")({ component: RedirectToSpace });
