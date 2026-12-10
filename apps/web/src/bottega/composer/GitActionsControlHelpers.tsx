/**
 * [INPUT]: Unified Bottega Git/PR quick action, overflow menu items, icon presentation, and action callbacks.
 * [OUTPUT]: Shared PR-aware action glyphs, tone helper, overflow item renderer, and overflow action dispatcher.
 * [POS]: Keeps Bottega's unified Git + PR split-button UI logic out of inherited GitActionsControl.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { GitStackedAction } from "@t3tools/contracts";
import { msg, useMessages } from "gt-react";
import {
  CheckIcon,
  CloudDownloadIcon,
  CloudUploadIcon,
  GitBranchPlusIcon,
  GitCommitIcon,
  InfoIcon,
  WrenchIcon,
} from "lucide-react";
import { Fragment } from "react";

import type { GitActionIconName } from "~/components/GitActionsControl.logic";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { MenuItem, MenuItemLabel, MenuSeparator } from "~/components/ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import type { getSourceControlPresentation } from "~/sourceControlPresentation";

import type {
  BottegaActionIcon,
  BottegaGitOverflowItem,
  BottegaQuickAction,
  RepoPrWorkflow,
} from "./threadDetailsGitPrActions";

type SourceControlIconComponent = ReturnType<typeof getSourceControlPresentation>["Icon"];

function BottegaGitActionIcon({
  icon,
  SourceControlIcon,
}: {
  readonly icon: GitActionIconName | BottegaActionIcon;
  readonly SourceControlIcon: SourceControlIconComponent;
}) {
  if (icon === "commit") return <GitCommitIcon />;
  if (icon === "push") return <CloudUploadIcon />;
  if (icon === "branch_plus") return <GitBranchPlusIcon />;
  if (icon === "merge") return <PullRequestGlyph.merged />;
  if (icon === "fix") return <WrenchIcon />;
  if (icon === "resolve") return <PullRequestGlyph.conflicting />;
  if (icon === "ready") return <CheckIcon />;
  return <SourceControlIcon />;
}

export function BottegaGitQuickActionIcon({
  quickAction,
  SourceControlIcon,
  className = "size-3.5",
}: {
  readonly quickAction: BottegaQuickAction;
  readonly className?: string;
  readonly SourceControlIcon: SourceControlIconComponent;
}) {
  const messages = useMessages();
  if ("iconOverride" in quickAction && quickAction.iconOverride) {
    if (quickAction.iconOverride === "branch_plus") {
      return <GitBranchPlusIcon className={className} />;
    }
    if (quickAction.iconOverride === "merge") {
      return <PullRequestGlyph.merged className={className} />;
    }
    if (quickAction.iconOverride === "fix") return <WrenchIcon className={className} />;
    if (quickAction.iconOverride === "resolve") {
      return <PullRequestGlyph.conflicting className={className} />;
    }
    if (quickAction.iconOverride === "ready") return <CheckIcon className={className} />;
    if (quickAction.iconOverride === "push") return <CloudUploadIcon className={className} />;
    if (quickAction.iconOverride === "commit") return <GitCommitIcon className={className} />;
    return <SourceControlIcon className={className} />;
  }
  if (quickAction.kind === "open_publish") return <CloudUploadIcon className={className} />;
  if (quickAction.kind === "run_pull") return <CloudDownloadIcon className={className} />;
  if (quickAction.kind === "run_action") {
    if (quickAction.action === "commit") return <GitCommitIcon className={className} />;
    if (quickAction.action === "push" || quickAction.action === "commit_push") {
      return <CloudUploadIcon className={className} />;
    }
    return <SourceControlIcon className={className} />;
  }
  if (quickAction.label === messages(msg({ context: "verb, git action" })`Commit`)) {
    return <GitCommitIcon className={className} />;
  }
  if (quickAction.label === messages(msg({ context: "verb, git action" })`Push`)) {
    return <CloudUploadIcon className={className} />;
  }
  return <InfoIcon className={className} />;
}

export function resolveBottegaQuickActionToneClass(
  quickAction: BottegaQuickAction,
): string | undefined {
  if (quickAction.tone === "success") return "text-diff-addition-foreground";
  if (quickAction.tone === "destructive") return "text-destructive";
  return undefined;
}

export function BottegaGitOverflowMenuItems({
  items,
  canWriteSourceControl,
  SourceControlIcon,
  repoPrWorkflow,
  onRunStackedAction,
  onOpenCommitDialog,
}: {
  readonly items: ReadonlyArray<BottegaGitOverflowItem>;
  readonly canWriteSourceControl: boolean;
  readonly SourceControlIcon: SourceControlIconComponent;
  readonly repoPrWorkflow: RepoPrWorkflow | null;
  readonly onRunStackedAction: (input: {
    readonly action: GitStackedAction;
    readonly featureBranch?: boolean;
  }) => void;
  readonly onOpenCommitDialog: () => void;
}) {
  const handleClick = (item: BottegaGitOverflowItem) => {
    if (item.disabled) return;
    if (item.kind === "open_pr") {
      repoPrWorkflow?.onOpenPr?.();
      return;
    }
    if (item.kind === "merge_remote_pr") {
      repoPrWorkflow?.onMergeRemote?.();
      return;
    }
    if (item.kind === "run_stacked" && item.action) {
      onRunStackedAction({
        action: item.action,
        ...(item.featureBranch ? { featureBranch: true } : {}),
      });
      return;
    }
    onOpenCommitDialog();
  };

  return items.map((item) => {
    const disabledReason = item.disabledReason ?? null;
    const requiresWrite = item.kind !== "open_pr" && item.kind !== "merge_remote_pr";
    const itemNode =
      item.disabled && disabledReason ? (
        <Popover>
          <PopoverTrigger
            openOnHover
            nativeButton={false}
            render={<span className="block w-full cursor-not-allowed" />}
          >
            <MenuItem disabled>
              <BottegaGitActionIcon icon={item.icon} SourceControlIcon={SourceControlIcon} />
              <MenuItemLabel>{item.label}</MenuItemLabel>
            </MenuItem>
          </PopoverTrigger>
          <PopoverPopup tooltipStyle side="left" align="center">
            {disabledReason}
          </PopoverPopup>
        </Popover>
      ) : (
        <MenuItem
          disabled={(requiresWrite && !canWriteSourceControl) || item.disabled}
          onClick={() => handleClick(item)}
        >
          <BottegaGitActionIcon icon={item.icon} SourceControlIcon={SourceControlIcon} />
          <MenuItemLabel>{item.label}</MenuItemLabel>
        </MenuItem>
      );

    return (
      <Fragment key={`${item.id}-${item.label}`}>
        {item.separatorBefore ? <MenuSeparator /> : null}
        {itemNode}
      </Fragment>
    );
  });
}
