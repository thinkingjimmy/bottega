/**
 * [INPUT]: The authenticated chat shell and the App catalog.
 * [OUTPUT]: The /apps/base workspace route.
 * [POS]: Enters Base from the Apps directory without selecting a project first.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { BaseWorkspace } from "../bottega/directory/base/BaseWorkspace";

export const Route = createFileRoute("/_chat/apps_/base")({ component: BaseWorkspace });
