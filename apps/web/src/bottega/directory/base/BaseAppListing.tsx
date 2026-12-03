/**
 * [INPUT]: The Base catalog state and the client draft and skill helpers.
 * [OUTPUT]: The first-use Base listing and a draft with the recording skill selected.
 * [POS]: The Base entry in the App directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { Navigate, useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { FolderIcon, LockKeyholeIcon, Table2Icon } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useScratchProject } from "~/hooks/useScratchProject";
import { useDirectoryCatalog } from "../AppDirectory";
import { AppListingHeader, AppListingIcon } from "../AppListing";
import { BaseAppPreview, baseListingAppearance } from "./BaseAppPreview";

const skillKind = "bottega-skill";
const baseSkillContextId = toKindScopedComposerContextId(skillKind, "use-base");

function UseBaseButton() {
  const gt = useGT();
  const router = useRouter();
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const { openScratchProject, scratchEnvironmentId } = useScratchProject();
  const scratchId = scratchEnvironmentId(null);
  const [starting, setStarting] = useState(false);

  async function openDraft() {
    const from = router.state.location.href;
    const scratch = !defaultProjectRef && scratchId ? await openScratchProject(scratchId) : null;
    const project =
      defaultProjectRef ?? (scratch && scopeProjectRef(scratch.environmentId, scratch.id));
    if (!project || router.state.location.href !== from) return;
    const skill = formatComposerContextReference({
      kind: skillKind,
      contextId: baseSkillContextId,
      label: gt("Use Base to record"),
    });
    await handleNewThread(project, { prompt: skill + " " });
  }

  function start() {
    setStarting(true);
    void openDraft()
      .catch(() => {
        toastManager.add({ type: "error", title: gt("Could not start a Base draft.") });
      })
      .finally(() => setStarting(false));
  }

  return (
    <div className={baseListingAppearance.action}>
      <Button size="xl" disabled={starting || (!defaultProjectRef && !scratchId)} onClick={start}>
        <T>Use</T>
      </Button>
    </div>
  );
}

export function BaseAppListing() {
  const { groups, hasBaseTables } = useDirectoryCatalog();
  if (hasBaseTables) return <Navigate to="/apps/base" replace />;
  if (groups.some((group) => group.pending))
    return (
      <p role="status" className="text-sm text-muted-foreground">
        <T>Loading tables…</T>
      </p>
    );
  return (
    <>
      <AppListingHeader
        icon={<AppListingIcon icon={Table2Icon} tone={baseListingAppearance.icon} />}
        title={<T>Base</T>}
        description={<T>Record data with Base, then view and edit your project tables.</T>}
        actions={<UseBaseButton />}
      />
      <BaseAppPreview />
      <section
        aria-labelledby="base-app-requirements"
        className="space-y-3 border-t border-border pt-5"
      >
        <h2 id="base-app-requirements" className="text-base font-semibold">
          <T>Requirements</T>
        </h2>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-4 text-sm">
          <div className="flex items-start gap-2">
            <FolderIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              <dt className="font-medium">
                <T>Project</T>
              </dt>
              <dd className="mt-0.5 text-muted-foreground">
                <T>Connect to the host for your project. Base stores data by project.</T>
              </dd>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <LockKeyholeIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              <dt className="font-medium">
                <T>Write access</T>
              </dt>
              <dd className="mt-0.5 text-muted-foreground">
                <T>You need Base write access to record or edit data.</T>
              </dd>
            </div>
          </div>
        </dl>
      </section>
    </>
  );
}
