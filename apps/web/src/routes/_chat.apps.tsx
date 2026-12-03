/**
 * [INPUT]: The authenticated chat shell.
 * [OUTPUT]: The /apps route.
 * [POS]: Mounts the Bottega App list beside the sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { AppDirectory } from "../bottega/directory/AppDirectory";

export const Route = createFileRoute("/_chat/apps")({ component: AppDirectory });
