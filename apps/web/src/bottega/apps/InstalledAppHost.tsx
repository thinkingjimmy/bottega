/**
 * [INPUT]: Validated installed App route and the connected computer and browser profile.
 * [OUTPUT]: A single desktop App slot that releases its hidden document after ten minutes.
 * [POS]: Lives beside the workspace outlet so changing routes never reparents Electron guests.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { InstalledAppId } from "@t3tools/contracts/bottega";
import { useMatch } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useBrowserDefaults } from "~/browser/browserDefaults";
import { isElectron } from "~/env";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";

const InstalledAppPage = lazy(async () => ({
  default: (await import("./InstalledAppPage")).InstalledAppPage,
}));

const isInstallation = Schema.is(InstalledAppId);
const RETAIN_MS = 10 * 60_000;

interface Target {
  readonly environmentId: EnvironmentId;
  readonly installationId: InstalledAppId;
}

export function InstalledAppSlot({
  current,
  children,
}: {
  readonly current: Target | null;
  readonly children: (props: Target & { active: boolean }) => ReactNode;
}) {
  const [last, setLast] = useState(current);
  if (
    current &&
    (current.environmentId !== last?.environmentId ||
      current.installationId !== last.installationId)
  ) {
    setLast(current);
  }
  const active = current !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Release the guest once the user stops switching back to it.
  useEffect(() => {
    if (active || !last) return;
    const timer = window.setTimeout(() => setLast(null), RETAIN_MS);
    return () => window.clearTimeout(timer);
  }, [active, last]);

  const target = current ?? last;
  if (!target) return null;
  return (
    <div
      key={JSON.stringify([target.environmentId, target.installationId])}
      className={active ? "contents" : "hidden"}
      hidden={!active}
      inert={!active}
    >
      {children({ ...target, active })}
    </div>
  );
}

function DesktopInstalledAppHost() {
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const { profileId } = useBrowserDefaults();
  const current = useMatch({
    from: "/_chat/apps_/installed/$installationId",
    shouldThrow: false,
    select: ({ params, search }) => {
      if (search.bindingId !== undefined) return null;
      const environmentId = search.environmentId ?? primary;
      const installationId = params.installationId;
      return environmentId && isInstallation(installationId)
        ? { environmentId, installationId }
        : null;
    },
  });
  return (
    <InstalledAppSlot key={profileId} current={current ?? null}>
      {(props) => (
        <Suspense>
          <InstalledAppPage {...props} />
        </Suspense>
      )}
    </InstalledAppSlot>
  );
}

export function InstalledAppHost() {
  return isElectron ? <DesktopInstalledAppHost /> : null;
}
