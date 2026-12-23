/**
 * [INPUT]: A thread group ID from the URL.
 * [OUTPUT]: A workspace route independent of the group's members.
 * [POS]: The chat layout retains the workspace under Settings.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/groups/$groupId")({});
