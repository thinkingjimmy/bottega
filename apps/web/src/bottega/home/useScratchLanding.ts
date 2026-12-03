/**
 * [INPUT]: useScratchProject's scratch environment and opener, the primary environment and the router.
 * [OUTPUT]: Provides useScratchLanding, which opens the scratch project once when home has no project.
 * [POS]: apps/web/src/bottega/home's first-run landing; routes/_chat.index.tsx then starts the draft in that project as it does for any project.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { useScratchProject } from "~/hooks/useScratchProject";
import { usePrimaryEnvironmentId } from "~/state/environments";

/**
 * "opening" while home waits for the scratch project; "unavailable" when no environment offers
 * one or opening failed, so home asks for a project instead.
 */
export function useScratchLanding(enabled: boolean): "opening" | "unavailable" {
  const router = useRouter();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const environmentId = scratchEnvironmentId(primaryEnvironmentId);
  const [failed, setFailed] = useState(false);
  const startedRef = useRef(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the scratch project once while still on home; the index route starts its draft
  useEffect(() => {
    // Opening after the user has left would pull them back to a draft.
    if (!enabled || environmentId === null || startedRef.current) return;
    if (router.state.location.pathname !== "/") return;
    startedRef.current = true;
    void openScratchProject(environmentId).then((project) => {
      if (project === null) setFailed(true);
    });
  }, [enabled, environmentId, openScratchProject, router]);

  return environmentId === null || failed ? "unavailable" : "opening";
}
