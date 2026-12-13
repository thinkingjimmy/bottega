import { RegistryContext } from "@effect/atom-react";
// bottega: Prefetch peer links on Connect (/settings/access) when environments-page is unified.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useRouter } from "@tanstack/react-router";
import { useContext } from "react";

import { developerAppSettingsPaths } from "~/bottega/directory/settings/paths";
import { peerLinkEnvironment, usePeerLinkHosts } from "../../state/peerLinks";
import { serverEnvironment } from "../../state/server";
import { sourceControlEnvironment } from "../../state/sourceControl";
import type { SettingsPath } from "./settingsSearch";
import { useOptionalSettingsScope } from "./SettingsScopeContext";

/**
 * Starts loading a settings section on hover or focus: its lazy route chunk, plus the slow
 * queries it opens with. Each query keeps its result for its idle TTL, so mounting and
 * releasing at once is enough for the page to find it warm.
 */
export function useSettingsSectionPrefetch() {
  const router = useRouter();
  const registry = useContext(RegistryContext);
  const scope = useOptionalSettingsScope();
  const environment = scope?.environment ?? null;
  const peerLinkHosts = usePeerLinkHosts();
  return (to: SettingsPath) => {
    void router.preloadRoute({ to });
    // bottega: Source control settings live on the Pull requests and Issues app settings pages.
    if (
      (to === developerAppSettingsPaths["pull-requests"] ||
        to === developerAppSettingsPaths.issues) &&
      environment?.connection.phase === "connected"
    ) {
      const input = { environmentId: environment.environmentId, input: {} };
      registry.mount(sourceControlEnvironment.discovery(input))();
    }
    if (to === "/settings/scheduled-tasks") {
      for (const entry of scope?.environments ?? []) {
        if (entry.connection.phase !== "connected" || entry.serverConfig === null) continue;
        const input = { environmentId: entry.environmentId, input: {} };
        registry.mount(serverEnvironment.scheduledTasksLive(input))();
      }
    }
    // bottega: Prefetch peer links on Connect (/settings/access) when environments-page is unified.
    if (
      to === "/settings/connections" ||
      (to === "/settings/access" && isHidden("environments-page"))
    ) {
      for (const host of peerLinkHosts) {
        const input = { environmentId: host.environmentId, input: {} };
        registry.mount(peerLinkEnvironment.list(input))();
      }
    }
  };
}
