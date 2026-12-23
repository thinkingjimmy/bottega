/**
 * [INPUT]: The welcome environment and its project creation permission.
 * [OUTPUT]: The action that creates the first App project and starts its conversation.
 * [POS]: Final action on the welcome page after an agent is ready.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { T, useGT } from "gt-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { waitForProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";

type OpenProject = (ref: ScopedProjectRef) => Promise<boolean>;

async function openLoadedProject(ref: ScopedProjectRef, open: OpenProject) {
  try {
    await waitForProject(ref);
    await open(ref);
    return true;
  } catch {
    return false;
  }
}

export function FirstAppButton({
  environmentId,
  blocked,
  open,
}: {
  environmentId: EnvironmentId;
  blocked: boolean;
  open: OpenProject;
}) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<ScopedProjectRef | null>(null);
  const create = useAtomCommand(projectEnvironment.createNew, { reportFailure: false });

  async function start() {
    if (busy) return;
    setBusy(true);
    let ref = created;
    if (!ref) {
      const result = await create({ environmentId, input: { name: gt`My first app` } });
      if (result._tag === "Success") {
        ref = scopeProjectRef(environmentId, result.value.projectId);
        setCreated(ref);
      }
    }
    if (!ref || !(await openLoadedProject(ref, open)))
      toastManager.add({ type: "error", title: gt`Could not open your first app project.` });
    setBusy(false);
  }
  return (
    <Button disabled={blocked || busy} onClick={() => void start()}>
      <T>Make your first app</T>
    </Button>
  );
}
