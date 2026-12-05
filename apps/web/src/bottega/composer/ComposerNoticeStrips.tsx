/**
 * [INPUT]: ComposerBannerStackItem and NoticeText from components/chat/ComposerBannerStack, the row parts of components/chat/ComposerBanner, and the ui Button, Popover, and Tooltip.
 * [OUTPUT]: ComposerNoticeStrips, ComposerQuestionFrame, COMPOSER_NOTICE_FRAME_CLASS_NAME, NoticeIconAction, and NoticeConfirmAction.
 * [POS]: apps/web/src/bottega/composer's notice rows. ChatComposer renders them at the top of ComposerSurface.Main, so a notice is part of the composer card instead of a card attached above it. Notice producers use NoticeIconAction for their grey secondary actions and NoticeConfirmAction for one that removes something.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import { useRef, type ReactNode } from "react";

import { ComposerBanner, type ComposerBannerVariant } from "~/components/chat/ComposerBanner";
import { NoticeText, type ComposerBannerStackItem } from "~/components/chat/ComposerBannerStack";
import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverClose,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";

// The machine comes first, then what needs you. The order is fixed so rows never trade places.
const GROUPS = ["environment", "attention"] as const;

const FADE_IN =
  "transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none";

const ROW_TONE: Record<ComposerBannerVariant, string> = {
  error: "border-error/20 bg-error/7",
  warning: "border-warning/22 bg-warning/10",
  default: "border-(--chat-composer-outline) bg-muted/50",
  info: "border-(--chat-composer-outline) bg-muted/50",
  success: "border-(--chat-composer-outline) bg-muted/50",
};

const ICON_TONE: Partial<Record<ComposerBannerVariant, string>> = {
  error: "text-error-foreground",
  warning: "text-warning-foreground",
  success: "text-success-foreground",
};

/** The card's outline takes the colour of its most serious notice; other notices leave it alone. */
export const COMPOSER_NOTICE_FRAME_CLASS_NAME = cn(
  "has-[>[data-composer-notice-severity]]:after:block",
  "has-[>[data-composer-notice-severity=warning]]:after:border-warning/45",
  "has-[>[data-composer-notice-severity=error]]:after:border-error/45",
  "[&:has(>[data-composer-notice-strips])>[data-chat-composer-surface]]:rounded-t-none",
);

function noticeSeverity(items: ReadonlyArray<ComposerBannerStackItem>) {
  if (items.some((item) => item.variant === "error")) return "error";
  if (items.some((item) => item.variant === "warning")) return "warning";
  return undefined;
}

/**
 * The top of the composer card: the notices, one row each, then the agent's question when it has
 * one (`children`, framed by ComposerQuestionFrame). Both sit inside the card, so nothing attached
 * above it can overlap the checkout tab.
 */
export function ComposerNoticeStrips({
  items,
  children,
}: {
  readonly items: ReadonlyArray<ComposerBannerStackItem>;
  readonly children?: ReactNode;
}) {
  if (items.length === 0 && !children) return null;
  const ordered = GROUPS.flatMap((group) =>
    items.filter((item) => (item.group ?? "attention") === group),
  );
  return (
    <div
      data-composer-notice-strips=""
      data-composer-notice-severity={noticeSeverity(ordered)}
      className="overflow-hidden rounded-t-(--chat-composer-radius)"
    >
      {ordered.map((item) => (
        <div key={item.id} className={FADE_IN}>
          <NoticeRow item={item} />
        </div>
      ))}
      {children}
    </div>
  );
}

/** Frames the agent's question as a section of the composer card, between the notices and the prompt. */
export function ComposerQuestionFrame({ children }: { readonly children: ReactNode }) {
  return (
    <div
      data-slot="composer-banner"
      data-chat-composer-top-drawer="true"
      className={cn(
        "@container border-(--chat-composer-outline) border-b bg-muted/30 px-1 py-1 text-xs/4",
        "[--composer-banner-icon-column:--spacing(7)] sm:[--composer-banner-icon-column:--spacing(6)]",
        FADE_IN,
      )}
    >
      {children}
    </div>
  );
}

function NoticeRow({ item }: { readonly item: ComposerBannerStackItem }) {
  const gt = useGT();
  const ellipsisOnly = item.textOverflow === "ellipsis";
  return (
    <div
      role={item.variant === "error" || item.variant === "warning" ? "alert" : undefined}
      data-slot="composer-banner"
      data-variant={item.variant}
      data-chat-composer-collapsed-controls="true"
      className={cn(
        "@container border-b px-1 py-(--composer-banner-padding-block) text-xs/4",
        "[--composer-banner-icon-column:--spacing(7)] [--composer-banner-padding-block:--spacing(1.25)] sm:[--composer-banner-icon-column:--spacing(6)]",
        ROW_TONE[item.variant],
      )}
    >
      <ComposerBanner.Row layout={ellipsisOnly ? "inline" : "wrap-actions"}>
        {item.icon != null && (
          <ComposerBanner.Icon
            className={cn("h-(--composer-banner-icon-column) self-start", ICON_TONE[item.variant])}
          >
            {item.icon}
          </ComposerBanner.Icon>
        )}
        <ComposerBanner.Content className="items-baseline whitespace-nowrap">
          <NoticeText
            detailsLabel={
              ellipsisOnly
                ? null
                : typeof item.title === "string"
                  ? gt`Show full title: ${{ title: item.title }}`
                  : gt`Show title details`
            }
            className={cn(
              "min-w-0 truncate font-medium leading-7 sm:leading-6",
              ellipsisOnly && item.description && "max-w-1/2",
            )}
          >
            {item.title}
          </NoticeText>
          {item.description ? (
            <NoticeText
              detailsLabel={
                ellipsisOnly
                  ? null
                  : typeof item.title === "string"
                    ? gt`Show details: ${{ title: item.title }}`
                    : gt`Show notice details`
              }
              className={cn(
                "w-0 min-w-0 grow truncate text-muted-foreground",
                !ellipsisOnly && "@max-[400px]:sr-only",
              )}
            >
              {item.description}
            </NoticeText>
          ) : null}
        </ComposerBanner.Content>
        {item.actions || item.onDismiss ? (
          <ComposerBanner.Actions className={ellipsisOnly ? undefined : "min-w-14 sm:min-w-12"}>
            {item.actions}
            {item.onDismiss ? (
              <ComposerBanner.Dismiss
                aria-label={item.dismissLabel ?? gt`Dismiss warning`}
                onClick={item.onDismiss}
              />
            ) : null}
          </ComposerBanner.Actions>
        ) : null}
      </ComposerBanner.Row>
      {item.children ? <ComposerBanner.Children>{item.children}</ComposerBanner.Children> : null}
    </div>
  );
}

/**
 * A grey icon action that removes something. A click opens a small confirmation right above the
 * button instead of a dialog; only its red button acts. Focus starts on Cancel, so Enter cannot
 * remove by accident, and Escape or a click elsewhere closes it.
 */
export function NoticeConfirmAction({
  icon,
  label,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
}) {
  const gt = useGT();
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={<Button size="icon-xs" variant="ghost-muted" aria-label={label} />}
            />
          }
        >
          {icon}
        </TooltipTrigger>
        <TooltipPopup side="top">{label}</TooltipPopup>
      </Tooltip>
      <PopoverPopup side="top" align="end" width="sm" padding="compact" initialFocus={cancelRef}>
        <PopoverTitle>{title}</PopoverTitle>
        <p className="mt-1.5 text-muted-foreground text-xs">{description}</p>
        <div className="mt-3 flex justify-end gap-1">
          <PopoverClose render={<Button ref={cancelRef} size="xs" variant="ghost" />}>
            {gt`Cancel`}
          </PopoverClose>
          <PopoverClose render={<Button size="xs" variant="destructive" />} onClick={onConfirm}>
            {confirmLabel}
          </PopoverClose>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

/**
 * A notice's secondary action as a grey icon. It follows the bold text action and comes before
 * the dismiss button; the tooltip names it.
 */
export function NoticeIconAction({
  icon,
  label,
  hint,
  disabled,
  onClick,
}: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipPopup side="top">
        {label}
        {hint ? <span className="block text-muted-foreground">{hint}</span> : null}
      </TooltipPopup>
    </Tooltip>
  );
}
