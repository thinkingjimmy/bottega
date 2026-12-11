/**
 * [INPUT]: The authenticated chat shell and SpacePage.
 * [OUTPUT]: The /apps/space workspace route.
 * [POS]: Entry point for the Space creation workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { SpacePage } from "../bottega/space/SpacePage";

export const Route = createFileRoute("/_chat/apps_/space")({ component: SpacePage });
