/**
 * [INPUT]: Mobile's environment connection runtime and project catalog.
 * [OUTPUT]: Mobile App queries, permission-checked commands, and renewal timing.
 * [POS]: The App directory and WebView share one RPC configuration.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createAppRpc } from "@t3tools/client-runtime/bottega/app-rpc";
import { connectionAtomRuntime } from "../../connection/runtime";
import { environmentProjects } from "../../state/projects";

export const mobileApps = createAppRpc(connectionAtomRuntime, environmentProjects.projectsAtom);
export const APP_ACCESS_REFRESH_LEAD_MS = 10 * 60_000;
