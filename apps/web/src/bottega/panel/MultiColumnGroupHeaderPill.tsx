/**
 * [INPUT]: MultiColumnGroupContext providing group metadata, state flags, snooze settings, and group action callbacks.
 * [OUTPUT]: MultiColumnGroupHeaderPill rendering the top-left group name pill and full group management dropdown menu.
 * [POS]: Replaces the single-thread title pill inside MultiColumnTopShelf when viewing a grouped multi-column workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { T, useGT, useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  ClockIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SquarePenIcon,
  Undo2Icon,
  UngroupIcon,
} from "lucide-react";
import { useState } from "react";

import { requestCustomSnooze } from "~/components/customSnoozeDialogStore";
import { ThreadGroupIcon } from "~/components/ProjectFavicon";
import type { ThreadGroupDestination } from "~/components/Sidebar.logic";
import {
  pickSnoozePreset,
  resolveSnoozePresets,
  type SnoozePreset,
} from "~/components/Sidebar.snooze";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { observeResize } from "~/lib/observeResize";
import { textDirection } from "~/textDirection";

import type { MultiColumnGroupContext } from "./multiColumnGroupTypes";

export interface MultiColumnGroupHeaderPillProps {
  readonly groupContext: MultiColumnGroupContext;
}

export function MultiColumnGroupHeaderPill({ groupContext }: MultiColumnGroupHeaderPillProps) {
  const gt = useGT();
  const m = useMessages();
  const { group } = groupContext;
  const [menuOpen, setMenuOpen] = useState(false);
  const [destinations, setDestinations] = useState<readonly ThreadGroupDestination[]>([]);
  const [presets, setPresets] = useState<readonly SnoozePreset[]>([]);
  const [cutOffName, setCutOffName] = useState<string | null>(null);

  const environmentId = groupContext.activeThreadRef.environmentId;
  const showPin = groupContext.isPinned || (!groupContext.isSettled && !groupContext.isSnoozed);
  const snoozeEligibleMembers = groupContext.members.filter(
    (member) =>
      member.archivedAt === null &&
      member.deletedAt === null &&
      member.settledOverride !== "settled",
  );
  const canSnoozeGroup =
    !groupContext.isSettled &&
    snoozeEligibleMembers.length > 0 &&
    snoozeEligibleMembers.every((member) => canSnooze(member, { now: groupContext.snoozeNow }));

  const prepareMenu = () => {
    setDestinations(groupContext.newThreadDestinations());
    if (!groupContext.isSnoozed) {
      setPresets(resolveSnoozePresets(new Date(), groupContext.timestampFormat, environmentId, m));
    }
  };

  return (
    <Menu
      open={menuOpen}
      onOpenChange={(nextOpen) => {
        if (nextOpen) prepareMenu();
        setMenuOpen(nextOpen);
      }}
    >
      <MenuTrigger
        render={
          <button
            type="button"
            data-multi-column-group-header-pill=""
            aria-label={gt`Group actions for ${{ name: group.name }}`}
            className="mb-1 flex h-7 max-w-60 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border/75 bg-background/85 px-2.5 text-xs font-medium text-foreground shadow-xs/5 transition-colors hover:border-border hover:bg-background data-popup-open:border-border data-popup-open:bg-background focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none [-webkit-app-region:no-drag]"
          />
        }
      >
        {group.icon ? <ThreadGroupIcon icon={group.icon} className="size-3.5 shrink-0" /> : null}
        <SharedTooltipTrigger
          render={
            <span
              ref={(node) => {
                if (node === null) return;
                return observeResize(node, () =>
                  setCutOffName(node.scrollWidth > node.clientWidth ? group.name : null),
                );
              }}
              className="min-w-0 truncate"
              dir={textDirection(group.name)}
            />
          }
          label={group.name}
          side="bottom"
          align="start"
          disabled={cutOffName !== group.name || menuOpen}
        >
          {group.name}
        </SharedTooltipTrigger>
        <ChevronDownIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
      </MenuTrigger>

      <MenuPopup align="start" side="bottom" sideOffset={6} className="min-w-52">
        {destinations.length > 1 ? (
          <MenuSub>
            <MenuSubTrigger>
              <SquarePenIcon />
              <T>New thread in group</T>
            </MenuSubTrigger>
            <MenuSubPopup>
              {destinations.map(({ projectRef, projectLabel, environmentLabel }) => (
                <MenuItem
                  key={`${projectRef.environmentId}:${projectRef.projectId}`}
                  onClick={() => groupContext.onNewThread(projectRef)}
                >
                  {projectLabel}
                  {environmentLabel ? <MenuItemDetail>{environmentLabel}</MenuItemDetail> : null}
                </MenuItem>
              ))}
            </MenuSubPopup>
          </MenuSub>
        ) : (
          <MenuItem
            disabled={destinations.length === 0}
            onClick={() => {
              const [destination] = destinations;
              if (destination) groupContext.onNewThread(destination.projectRef);
            }}
          >
            <SquarePenIcon />
            <T>New thread in group</T>
          </MenuItem>
        )}

        <MenuSeparator />

        {showPin ? (
          <MenuItem disabled={!groupContext.canPin} onClick={groupContext.onPinGroup}>
            {groupContext.isPinned ? <PinOffIcon /> : <PinIcon />}
            {groupContext.isPinned ? <T>Unpin group</T> : <T>Pin group</T>}
          </MenuItem>
        ) : null}

        <MenuItem disabled={!groupContext.canSettle} onClick={groupContext.onSettleGroup}>
          {groupContext.isSettled ? <Undo2Icon /> : <CircleCheckIcon />}
          {groupContext.isSettled ? <T>Reopen group</T> : <T>Settle group</T>}
        </MenuItem>

        {groupContext.isSnoozed ? (
          <MenuItem disabled={!groupContext.canSettle} onClick={groupContext.onWakeGroup}>
            <AlarmClockOffIcon />
            <T>Wake group</T>
          </MenuItem>
        ) : (
          <MenuSub>
            <MenuSubTrigger disabled={!groupContext.canSettle || !canSnoozeGroup}>
              <ClockIcon />
              <T>Snooze group</T>
            </MenuSubTrigger>
            <MenuSubPopup>
              {presets.map((preset) => (
                <MenuItem
                  key={preset.id}
                  onClick={() => {
                    const choice = pickSnoozePreset(
                      presets,
                      preset.id,
                      groupContext.timestampFormat,
                      environmentId,
                      m,
                    );
                    if (choice) groupContext.onSnoozeGroup(choice);
                  }}
                >
                  {preset.label}
                  <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
                </MenuItem>
              ))}
              {presets.length > 0 ? <MenuSeparator /> : null}
              <MenuItem
                onClick={async () => {
                  const choice = await requestCustomSnooze();
                  if (choice) groupContext.onSnoozeGroup(choice);
                }}
              >
                <T>Custom…</T>
              </MenuItem>
            </MenuSubPopup>
          </MenuSub>
        )}

        <MenuSeparator />

        <MenuItem
          disabled={!groupContext.canEdit}
          onClick={() => groupContext.onEditGroup("rename")}
        >
          <PencilIcon />
          {isHidden("thread-group-appearance") ? <T>Rename group</T> : <T>Edit group</T>}
        </MenuItem>
        <MenuItem
          disabled={!groupContext.canEdit}
          onClick={() => groupContext.onEditGroup("dissolve")}
        >
          <UngroupIcon />
          <T>Ungroup threads</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
