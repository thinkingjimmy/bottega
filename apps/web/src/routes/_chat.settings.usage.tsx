/**
 * [INPUT]: UsagePage and the Settings route layout.
 * [OUTPUT]: The /settings/usage route.
 * [POS]: Opens the Usage report and model price editor beside Settings navigation.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createFileRoute } from "@tanstack/react-router";
import { UsagePage } from "../components/usage/UsagePage";

export const Route = createFileRoute("/_chat/settings/usage")({ component: UsagePage });
