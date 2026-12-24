/**
 * [INPUT]: An App reference, environment ID, in-App route, or renderer URL.
 * [OUTPUT]: The independent App window URL and its selected remote environment.
 * [POS]: The window route helper of apps/routes. Keeps window navigation and standalone client startup on the same route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppRef } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";

const appWindowPrefix = "/app-window/";
const isEnvironmentId = Schema.is(EnvironmentId);

export function isAppWindowPath(pathname: string | undefined): boolean {
  return pathname?.startsWith(appWindowPrefix) === true;
}

export function appWindowPath(
  { projectId, appId }: AppRef,
  environmentId?: EnvironmentId,
  route?: string,
): string {
  const path = appWindowPrefix + encodeURIComponent(projectId) + "/" + encodeURIComponent(appId);
  const search = new URLSearchParams();
  if (environmentId) search.set("environmentId", environmentId);
  if (route) search.set("route", route);
  return search.size ? `${path}?${search}` : path;
}

export function appWindowEnvironment(
  location: Pick<Location, "pathname" | "search"> | undefined,
): EnvironmentId | undefined {
  if (!location || !isAppWindowPath(location.pathname)) return;
  const id = new URLSearchParams(location.search).get("environmentId");
  if (isEnvironmentId(id)) return id;
}
