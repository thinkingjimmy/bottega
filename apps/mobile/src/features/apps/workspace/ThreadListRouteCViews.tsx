/**
 * [INPUT]: Section labels, disclosure state, proximity topBreak, pane role, and pending/draft row presentation state.
 * [OUTPUT]: Proximity-aware section headers (including Pinned and Inbox) aligned to the folder icon/label rails, and complete pending/draft row content.
 * [POS]: Keeps Bottega's Route C section and pending-row presentation outside inherited thread-list-items.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { msg, part, plural, T, useGT, useMessages } from "gt-react-native";
import { memo } from "react";
import { Pressable, View } from "react-native";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { selectedThreadRowColors } from "../../threads/thread-list-row-appearance";
import type { MobileSectionTopBreak } from "./mobileThreadListLayout.logic";
import { ThreadSectionDivider } from "./ThreadRowHairline";
import {
  THREAD_LIST_SECTION_COLUMN_GAPS,
  THREAD_LIST_SECTION_ICON_SLOTS,
  THREAD_LIST_SECTION_INSETS,
} from "./threadListRowInsets";
import {
  ThreadRowEnvironmentSubtitle,
  type MobileRowHostIndicator,
} from "./ThreadRowConnectionIndicator";

export interface RouteCThreadListSectionProps {
  readonly label: string;
  readonly pane?: "screen" | "sidebar";
  readonly tone?: "default" | "snoozed";
  readonly topBreak?: MobileSectionTopBreak | undefined;
  readonly icon?: AppSymbolName | undefined;
  readonly iconTintClassName?: string | undefined;
  readonly hideCountWhenExpanded?: boolean | undefined;
  readonly disclosure?: {
    readonly expanded: boolean;
    readonly disabled?: boolean;
    readonly onToggle: () => void;
    readonly accessibilityLabel: string;
    readonly accessibilityHint: string;
    readonly trailingCount?: number;
  };
}

export function RouteCThreadListSection(props: RouteCThreadListSectionProps) {
  const snoozed = props.tone === "snoozed";
  const sidebarPane = props.pane === "sidebar";
  const effectiveTopBreak: MobileSectionTopBreak = props.topBreak ?? "first";
  const trailingCount = props.disclosure?.trailingCount;
  const showCount =
    trailingCount !== undefined && !(props.hideCountWhenExpanded && props.disclosure?.expanded);
  const textColor = sidebarPane
    ? "text-drawer-foreground-muted"
    : snoozed
      ? "text-foreground-secondary"
      : "text-foreground-muted";
  const defaultIconTint = sidebarPane
    ? "accent-drawer-foreground-muted"
    : snoozed
      ? "accent-adaptive-sky-600-400"
      : "accent-foreground-muted";
  const horizontalInset = sidebarPane
    ? THREAD_LIST_SECTION_INSETS.sidebar
    : THREAD_LIST_SECTION_INSETS.screen;
  const iconSlotSize = sidebarPane
    ? THREAD_LIST_SECTION_ICON_SLOTS.sidebar
    : THREAD_LIST_SECTION_ICON_SLOTS.screen;
  const columnGap = sidebarPane
    ? THREAD_LIST_SECTION_COLUMN_GAPS.sidebar
    : THREAD_LIST_SECTION_COLUMN_GAPS.screen;
  const className = cn(
    "flex-row items-center",
    effectiveTopBreak === "first" && "mt-1",
    props.disclosure ? "min-h-[44px] py-2" : "pb-1 pt-1.5",
  );
  const content = (
    <>
      {props.icon ? (
        <View className="shrink-0 items-center justify-center" style={{ width: iconSlotSize }}>
          <SymbolView
            name={props.icon}
            size={sidebarPane ? 12 : 14}
            tintColorClassName={props.iconTintClassName ?? defaultIconTint}
            type="monochrome"
          />
        </View>
      ) : null}
      <Text
        className={cn(
          props.disclosure
            ? sidebarPane
              ? "text-xs font-t3-medium"
              : "text-sm font-t3-medium"
            : sidebarPane
              ? "text-2xs font-t3-semibold"
              : "text-xs font-t3-semibold",
          "min-w-0 flex-1",
          textColor,
        )}
        numberOfLines={1}
      >
        {props.label}
      </Text>
      {showCount || props.disclosure ? (
        <View className="shrink-0 flex-row items-center gap-1.5">
          {showCount ? (
            <Text
              className={cn(
                sidebarPane ? "text-2xs" : "text-xs",
                "shrink-0 tabular-nums",
                textColor,
              )}
            >
              {trailingCount}
            </Text>
          ) : null}
          {props.disclosure ? (
            <SymbolView
              name={props.disclosure.expanded ? "chevron.down" : "chevron.right"}
              size={sidebarPane ? 11 : 12}
              tintColorClassName={
                sidebarPane
                  ? "accent-drawer-foreground-muted"
                  : snoozed
                    ? "accent-icon-muted"
                    : "accent-foreground-muted"
              }
              type="monochrome"
            />
          ) : null}
        </View>
      ) : null}
    </>
  );

  return (
    <View>
      {effectiveTopBreak === "section" ? <ThreadSectionDivider pane={props.pane} /> : null}
      {props.disclosure ? (
        <Pressable
          accessibilityHint={props.disclosure.accessibilityHint}
          accessibilityLabel={props.disclosure.accessibilityLabel}
          accessibilityRole="button"
          accessibilityState={{
            disabled: props.disclosure.disabled,
            expanded: props.disclosure.expanded,
          }}
          className={className}
          disabled={props.disclosure.disabled}
          onPress={props.disclosure.onToggle}
          style={({ pressed }) => ({
            columnGap,
            paddingHorizontal: horizontalInset,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          {content}
        </Pressable>
      ) : (
        <View
          className={className}
          style={{
            columnGap,
            paddingHorizontal: horizontalInset,
          }}
        >
          {content}
        </View>
      )}
    </View>
  );
}

const PINNED_SHELF_COPY = {
  label: msg({ context: "thread list section" })`Pinned`,
  count: (count: number) =>
    msg`${plural({ count }, { one: part`${{ count }} pinned thread`, other: part`${{ count }} pinned threads` })}`,
  collapse: msg("Collapses the pinned threads."),
  expand: msg("Expands the pinned threads."),
} as const;

export const ThreadListPinnedShelfHeader = memo(function ThreadListPinnedShelfHeader(props: {
  readonly count: number;
  readonly disabled?: boolean;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly pane?: "screen" | "sidebar";
  readonly topBreak?: MobileSectionTopBreak | undefined;
}) {
  const m = useMessages();
  return (
    <RouteCThreadListSection
      label={m(PINNED_SHELF_COPY.label)}
      pane={props.pane}
      topBreak={props.topBreak}
      icon="pin.fill"
      iconTintClassName="accent-adaptive-amber-700-300"
      hideCountWhenExpanded
      disclosure={{
        expanded: props.expanded,
        disabled: props.disabled,
        onToggle: props.onToggle,
        accessibilityLabel: m(PINNED_SHELF_COPY.count(props.count)),
        accessibilityHint: m(
          props.expanded ? PINNED_SHELF_COPY.collapse : PINNED_SHELF_COPY.expand,
        ),
        trailingCount: props.count,
      }}
    />
  );
});

export const ThreadListInboxShelfHeader = memo(function ThreadListInboxShelfHeader(props: {
  readonly pane?: "screen" | "sidebar";
  readonly topBreak?: MobileSectionTopBreak | undefined;
}) {
  const gt = useGT();
  return (
    <RouteCThreadListSection
      label={gt({ context: "thread list section" })`Inbox`}
      pane={props.pane}
      topBreak={props.topBreak}
      icon="tray"
    />
  );
});

export function PendingRowRouteCContent(props: {
  readonly title: string;
  readonly isDraft: boolean;
  readonly inProjectFolder: boolean;
  readonly environmentId: EnvironmentId;
  readonly project: EnvironmentProject | null;
  readonly projectDisplayName?: string | null;
  readonly projectIconFallbacks: ReadonlyArray<EnvironmentProject> | undefined;
  readonly branch: string | null;
  readonly environmentLabel: string | null;
  readonly environmentMachine: EnvironmentMachineKind | undefined;
  readonly availability: MobileRowHostIndicator | null;
  readonly machineIconSize: number;
  readonly selected: boolean;
  readonly pane?: "screen" | "sidebar";
  readonly foregroundClassName: string;
  readonly mutedForegroundClassName: string;
  readonly tertiaryForegroundClassName: string;
  readonly tertiaryIconTintClassName: string;
}) {
  const sidebarPane = props.pane === "sidebar";
  const compactPendingIconSize = sidebarPane ? 12 : 13;
  const projectLabel =
    !props.inProjectFolder && props.project && !props.project.isScratch
      ? (props.projectDisplayName ?? props.project.title)
      : null;
  const showMetadataRow = Boolean(
    projectLabel || props.branch || props.environmentLabel || props.availability,
  );
  return (
    <View className={sidebarPane ? "gap-0.5" : "gap-1"}>
      <View className="flex-row items-center gap-2">
        <Text
          className={cn(
            "min-w-0 flex-1 font-t3-medium",
            sidebarPane ? "text-sm" : "text-base",
            props.selected
              ? selectedThreadRowColors.foregroundClassName
              : props.foregroundClassName,
          )}
          numberOfLines={1}
        >
          {props.title}
        </Text>
        {props.isDraft ? (
          <View className="shrink-0 flex-row items-center gap-1">
            <SymbolView
              name="square.and.pencil"
              size={sidebarPane ? 12 : 13}
              tintColorClassName={
                props.selected
                  ? selectedThreadRowColors.iconTintClassName
                  : "accent-adaptive-amber-700-300"
              }
              type="monochrome"
              weight="semibold"
            />
            <Text
              className={cn(
                sidebarPane ? "text-2xs" : "text-xs",
                "font-t3-bold",
                props.selected
                  ? selectedThreadRowColors.foregroundClassName
                  : "text-adaptive-amber-700-300",
              )}
            >
              <T>Draft</T>
            </Text>
          </View>
        ) : null}
      </View>
      {!props.isDraft ? (
        <Text
          className={cn(
            sidebarPane ? "text-2xs" : "text-xs",
            props.selected
              ? selectedThreadRowColors.foregroundClassName
              : props.tertiaryForegroundClassName,
          )}
          numberOfLines={1}
        >
          <T>Sends on reconnect</T>
        </Text>
      ) : null}
      {showMetadataRow ? (
        <View className="flex-row items-center gap-1.5">
          {projectLabel && props.project ? (
            <View className="min-w-0 shrink flex-row items-center gap-1.5">
              <ProjectFavicon
                environmentId={props.environmentId}
                faviconPath={props.project.faviconPath}
                projectIcon={props.project.projectIcon}
                size={compactPendingIconSize}
                projectTitle={props.project.title}
                workspaceRoot={props.project.workspaceRoot}
                fallbackProjects={props.projectIconFallbacks ?? []}
              />
              <Text
                className={cn(
                  "min-w-0 shrink",
                  sidebarPane ? "text-2xs" : "text-xs",
                  props.selected
                    ? selectedThreadRowColors.mutedForegroundClassName
                    : props.tertiaryForegroundClassName,
                )}
                numberOfLines={1}
              >
                {projectLabel}
              </Text>
            </View>
          ) : null}
          {props.branch || props.environmentLabel || props.availability ? (
            <ThreadRowEnvironmentSubtitle
              branch={props.branch}
              environmentLabel={props.environmentLabel}
              environmentMachine={props.environmentMachine}
              availability={props.availability}
              machineIconSize={props.machineIconSize}
              selected={props.selected}
              pane={props.pane}
              mutedForegroundClassName={props.mutedForegroundClassName}
              tertiaryForegroundClassName={props.tertiaryForegroundClassName}
              tertiaryIconTintClassName={props.tertiaryIconTintClassName}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
