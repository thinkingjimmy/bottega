/**
 * [INPUT]: Environment id, repository cwd, current branch name, and thread ref for toast grouping.
 * [OUTPUT]: Panel-aligned branch picker row for non-primary repositories inside ThreadDetailsCodeSection.
 * [POS]: Brings secondary repositories to parity with the primary repository's Branch row.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthSourceControlWriteScope } from "@t3tools/contracts/auth";
import { trimAsciiWhitespace, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { VcsRef } from "@t3tools/contracts/git";
import { useGT, useMessages } from "gt-react";
import { GitBranchIcon } from "~/bottega/icons";
import { useState, useTransition } from "react";

import { BranchPicker, BranchPickerRefItem } from "~/components/BranchPicker";
import {
  deriveLocalBranchNameFromRemoteRef,
  sanitizeNewRefName,
  toBranchActionErrorMessage,
} from "~/components/BranchToolbar.logic";
import { ComposerContextLabel } from "~/components/ComposerContextLabel";
import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_CONTROL_TEXT_CLASS,
  THREAD_DETAILS_PANEL_ICON_CLASS,
} from "~/components/chat/threadDetailsPanelStyles";
import { ComboboxTrigger } from "~/components/ui/combobox";
import { ThreadBranchLabel } from "./ThreadBranchLabel";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { usePaginatedBranches } from "~/state/queries";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";

export function ThreadDetailsRepoBranchRow({
  environmentId,
  threadRef,
  cwd,
  branch,
  baseBranch,
  isRepository,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string;
  readonly branch: string | null;
  readonly baseBranch: string | null;
  readonly isRepository: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const canWrite = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [optimisticBranch, setOptimisticBranch] = useState<string | null>(null);
  const [isSwitching, startSwitch] = useTransition();
  const switchRef = useAtomCommand(vcsEnvironment.switchRef, { reportFailure: false });

  const trimmedQuery = trimAsciiWhitespace(query);
  const branchState = usePaginatedBranches(
    {
      environmentId,
      cwd: open && isRepository ? cwd : null,
      query: sanitizeNewRefName(trimmedQuery),
    },
    messages,
  );
  const refsByName = new Map<string, VcsRef>(branchState.refs.map((ref) => [ref.name, ref]));
  const items = branchState.refs.map((ref) => ref.name);
  const displayBranch = optimisticBranch ?? branch ?? gt`Detached HEAD`;

  if (!isRepository) return null;

  if (!canWrite) {
    return (
      <div
        data-code-row=""
        className={cn(
          "flex h-8 min-w-0 items-center gap-2.5 px-2.5",
          THREAD_DETAILS_PANEL_CONTROL_TEXT_CLASS,
        )}
      >
        <GitBranchIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
        <span data-code-row-title="" className="min-w-0 flex-1 truncate">
          <ThreadBranchLabel branch={displayBranch} base={baseBranch} />
        </span>
      </div>
    );
  }

  const handleSelect = (name: string) => {
    const picked = refsByName.get(name);
    if (!picked) return;
    setOpen(false);
    setQuery("");
    const targetName = picked.isRemote
      ? deriveLocalBranchNameFromRemoteRef(picked.name, picked.remoteName)
      : picked.name;
    startSwitch(async () => {
      setOptimisticBranch(targetName);
      const result = await switchRef({
        environmentId,
        input: { cwd, refName: picked.name },
      });
      setOptimisticBranch(null);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not switch branch`,
            description: toBranchActionErrorMessage(error, messages),
            data: { threadRef },
          }),
        );
      }
    });
  };

  return (
    <BranchPicker
      items={items}
      filteredItems={items}
      value={branch}
      query={query}
      onQueryChange={setQuery}
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setQuery("");
      }}
      onSelectItem={handleSelect}
      hasNextPage={
        branchState.data?.nextCursor !== null && branchState.data?.nextCursor !== undefined
      }
      isFetchingNextPage={branchState.isFetchingNextPage}
      onLoadNext={branchState.loadNext}
      statusText={branchState.error}
      isLoadingRefs={branchState.isLoadingFirstPage}
      popupProps={{ side: "bottom", align: "start", className: "flex w-(--anchor-width) flex-col" }}
      renderItem={(value, index) => {
        const ref = refsByName.get(value);
        if (!ref) return null;
        return (
          <BranchPickerRefItem
            key={value}
            branch={ref}
            projectCwd={cwd}
            index={index}
            onClick={() => handleSelect(value)}
          />
        );
      }}
    >
      <ComboboxTrigger
        render={<ThreadDetailsControl part="select" data-code-row="" />}
        className="min-w-0 max-w-full active:scale-100"
        disabled={isSwitching}
        aria-label={gt`Branch: ${{ branch: displayBranch }}`}
      >
        <GitBranchIcon className={cn("size-3 shrink-0", THREAD_DETAILS_PANEL_ICON_CLASS)} />
        <ComposerContextLabel displayMode="panel">
          <ThreadBranchLabel branch={displayBranch} base={optimisticBranch ? null : baseBranch} />
        </ComposerContextLabel>
      </ComboboxTrigger>
    </BranchPicker>
  );
}
