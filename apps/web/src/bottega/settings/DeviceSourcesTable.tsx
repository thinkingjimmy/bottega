/**
 * [INPUT]: Device source summaries, platform reports, optional platform-column actions, and row actions.
 * [OUTPUT]: A table of device sources with platform status details, per-platform configuration triggers, and row actions.
 * [POS]: Renders the Devices settings section for DeviceSourcesSettings.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DevicePlatform, DevicePlatformAvailability, EnvironmentId } from "@t3tools/contracts";
import { Fragment, useId, type ReactNode } from "react";
import { T, useGT } from "gt-react";
import { CheckIcon, MoreVertical, PencilIcon, SettingsIcon } from "lucide-react";

import { AndroidIcon, AppleIcon } from "../../components/Icons";
import { Button, InlineButton } from "../../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../../components/ui/menu";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../../components/ui/popover";
import { Spinner } from "../../components/ui/spinner";
import { cn } from "../../lib/utils";

export interface SourceStatus {
  readonly tone: "pending" | "warning" | "error";
  readonly label: string;
  readonly detail?: string | undefined;
  readonly action?: { readonly label: string; readonly run: () => void } | undefined;
}

interface SourceEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly added: boolean;
  readonly status?: SourceStatus | undefined;
  readonly platforms?: ReadonlyArray<DevicePlatformAvailability> | undefined;
}

interface SourceActions {
  readonly disabled: boolean;
  readonly onEdit: () => void;
  readonly onRemove: () => void;
  readonly extra?: ReactNode;
}

export interface SourcePlatformAction {
  readonly label: string;
  readonly customized?: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}

export interface SourceRow {
  readonly key: string;
  readonly title: string;
  readonly kind?: string;
  readonly description: ReactNode;
  readonly detail?: ReactNode;
  readonly environments: ReadonlyArray<SourceEnvironment>;
  /** Shared accounts and hosts can report the same reason to every environment. */
  readonly shared: boolean;
  readonly actions?: SourceActions;
  readonly platformActions?: Readonly<Partial<Record<DevicePlatform, SourcePlatformAction>>>;
}

const PLATFORMS = [
  { platform: "ios", label: "iOS", Icon: AppleIcon },
  { platform: "android", label: "Android", Icon: AndroidIcon },
] as const;

export function DeviceSourcesTable({ rows }: { rows: ReadonlyArray<SourceRow> }) {
  const gt = useGT();
  return (
    <div className="@container">
      <table className="w-full table-fixed border-separate border-spacing-0 text-xs">
        <caption className="sr-only">{gt`Device sources`}</caption>
        <colgroup>
          <col />
          <col className="w-1/5 @min-[32rem]:w-20 @max-[22rem]:w-12" />
          <col className="w-1/4 @min-[32rem]:w-28 @max-[22rem]:w-18" />
          <col className="w-18 @min-[32rem]:w-22 pointer-coarse:w-22" />
        </colgroup>
        <thead className="text-muted-foreground [&_th]:border-b [&_th]:border-border/60 [&_th]:bg-muted/50 [&_th]:py-2 [&_th]:font-medium">
          <tr>
            <th scope="col" className="rounded-ss-xl px-3 text-start sm:px-4">
              {gt({ context: "device source table column" })`Source`}
            </th>
            {PLATFORMS.map(({ platform, label, Icon }) => (
              <th key={platform} scope="col" className="px-0.5 text-center">
                <span className="inline-flex items-center gap-0.5 align-middle @min-[22rem]:gap-1">
                  <Icon className="size-3 shrink-0 @min-[22rem]:size-3.5 @max-[18rem]:hidden" />
                  {label}
                </span>
              </th>
            ))}
            <th scope="col" className="rounded-se-xl px-0.5 text-center wrap-anywhere">
              {gt`Actions`}
            </th>
          </tr>
        </thead>
        <tbody className="[&>tr+tr>*]:border-t [&>tr+tr>*]:border-border/60">
          {rows.map((row) => (
            <DeviceSourceTableRow key={row.key} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeviceSourceTableRow({ row }: { row: SourceRow }) {
  const titleId = useId();
  const several = row.environments.length > 1;
  const known = row.environments.filter(
    (environment) => environment.added && environment.platforms !== undefined,
  );
  const issues = row.environments.filter(
    (environment): environment is SourceEnvironment & { status: SourceStatus } =>
      environment.status !== undefined,
  );
  const problems = issues.filter((environment) => environment.status.tone !== "pending");
  const pending = issues.find((environment) => environment.status.tone === "pending");
  return (
    <tr>
      <th
        scope="row"
        aria-labelledby={titleId}
        className="py-3 ps-3 pe-1 text-start font-normal wrap-anywhere sm:ps-4"
      >
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <p id={titleId} className="min-w-0 text-sm font-medium">
            {row.title}
          </p>
          {row.kind ? (
            <span className="shrink-0 rounded border border-border px-1 text-3xs tracking-wide text-muted-foreground uppercase">
              {row.kind}
            </span>
          ) : null}
        </div>
        <p className="text-muted-foreground">{row.description}</p>
        {row.detail ? (
          <p className="mt-1 font-mono text-2xs text-muted-foreground wrap-anywhere">
            {row.detail}
          </p>
        ) : null}
        {problems.map((environment) => (
          <p
            key={environment.environmentId}
            role="status"
            className={cn(
              "mt-1 flex flex-wrap items-center gap-1.5",
              environment.status.tone === "error" ? "text-destructive" : "text-warning",
            )}
          >
            <span className="min-w-0">
              {several ? `${environment.label}: ` : ""}
              {environment.status.tone === "error" && !several && environment.status.detail
                ? environment.status.detail
                : environment.status.label}
            </span>
            {environment.status.detail && (several || environment.status.tone === "warning") ? (
              <Popover>
                <PopoverTrigger render={<InlineButton />}>
                  <T>Details</T>
                </PopoverTrigger>
                <PopoverPopup side="bottom" align="start" width="lg" padding="compact">
                  <p className="font-mono text-xs wrap-anywhere whitespace-pre-wrap text-muted-foreground">
                    {environment.status.detail}
                  </p>
                </PopoverPopup>
              </Popover>
            ) : null}
            {environment.status.action ? (
              <InlineButton onClick={environment.status.action.run}>
                {environment.status.action.label}
              </InlineButton>
            ) : null}
          </p>
        ))}
        {pending ? (
          <span role="status" className="mt-1 flex items-center gap-1.5 text-muted-foreground">
            <Spinner size="xs" />
            {pending.status.label}
          </span>
        ) : null}
      </th>
      {PLATFORMS.map((entry) => (
        <td key={entry.platform} className="px-0.5 py-2 text-center align-middle">
          {pending ? null : <PlatformStatus entry={entry} row={row} known={known} />}
        </td>
      ))}
      <td className="py-2 text-center align-middle">
        {row.actions ? <DeviceSourceActions label={row.title} actions={row.actions} /> : null}
      </td>
    </tr>
  );
}

function DeviceSourceActions({ label, actions }: { label: string; actions: SourceActions }) {
  const gt = useGT();
  return (
    <div className="inline-flex items-center gap-1 align-middle pointer-coarse:gap-3 sm:pointer-coarse:gap-4">
      <Button
        size="icon-sm"
        variant="ghost-muted"
        disabled={actions.disabled}
        aria-label={gt`Edit ${{ name: label }}`}
        aria-haspopup="dialog"
        onClick={actions.onEdit}
      >
        <PencilIcon aria-hidden />
      </Button>
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost-muted"
              disabled={actions.disabled}
              aria-label={gt`More actions for ${{ label }}`}
            />
          }
        >
          <MoreVertical aria-hidden />
        </MenuTrigger>
        <MenuPopup align="end">
          {actions.extra}
          <MenuItem variant="destructive" onClick={actions.onRemove}>
            {gt({ context: "verb, removes a device source" })`Remove`}
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}

function PlatformStatus({
  entry,
  row,
  known,
}: {
  entry: (typeof PLATFORMS)[number];
  row: SourceRow;
  known: ReadonlyArray<SourceEnvironment>;
}) {
  const gt = useGT();
  const platformAction = row.platformActions?.[entry.platform];
  const availability = (environment: SourceEnvironment) =>
    environment.platforms?.find((candidate) => candidate.platform === entry.platform);
  const firstReport = known.map(availability).find((report) => report !== undefined);
  if (!firstReport) {
    if (!platformAction) return null;
    return (
      <Button
        size={platformAction.customized ? "xs" : "icon-sm"}
        variant={platformAction.customized ? "ghost" : "ghost-muted"}
        disabled={platformAction.disabled}
        aria-label={platformAction.label}
        aria-haspopup="dialog"
        className="max-w-full"
        onClick={platformAction.onClick}
      >
        {platformAction.customized ? (
          <span className="min-w-0 truncate text-xs">
            {gt({ context: "device platform directory customized" })`Custom`}
          </span>
        ) : null}
        <SettingsIcon aria-hidden className="size-3.5 shrink-0" />
      </Button>
    );
  }

  const availableOn = known.filter((environment) => availability(environment)?.available);
  const unavailableOn = known.filter((environment) => !availability(environment)?.available);
  const notAdded = row.environments.filter((environment) => !environment.added);
  const available = availableOn.length > 0;
  const partial = available && (unavailableOn.length > 0 || notAdded.length > 0);
  const availableLabel = gt({ context: "device platform status" })`Available`;
  if (available && !partial) {
    if (platformAction) {
      return (
        <Button
          size="xs"
          variant={platformAction.customized ? "ghost" : "ghost-muted"}
          disabled={platformAction.disabled}
          aria-label={platformAction.label}
          aria-haspopup="dialog"
          className="max-w-full"
          onClick={platformAction.onClick}
        >
          <CheckIcon aria-hidden className="size-3.5 shrink-0 text-success-foreground" />
          <span
            className={cn("min-w-0 truncate text-xs", !platformAction.customized && "font-normal")}
          >
            {platformAction.customized
              ? gt({ context: "device platform directory customized" })`Custom`
              : availableLabel}
          </span>
          <SettingsIcon aria-hidden className="size-3 shrink-0 opacity-70" />
        </Button>
      );
    }
    return (
      <span className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-1 align-middle text-muted-foreground">
        <CheckIcon aria-hidden className="size-3.5 shrink-0 text-success-foreground" />
        <span className="min-w-0 wrap-anywhere">{availableLabel}</span>
      </span>
    );
  }

  const unavailableLabel = gt`Not available`;
  const statusLabel = partial ? gt`Partly available` : unavailableLabel;
  const uniform =
    row.shared &&
    known.every((environment) => {
      const report = availability(environment);
      return report?.available === firstReport.available && report?.reason === firstReport.reason;
    });
  const several = row.environments.length > 1;
  const sharedGroups = [
    ...(uniform
      ? [
          [
            "connected",
            gt`Connected`,
            row.environments.filter((environment) => environment.added),
          ] as const,
        ]
      : [
          ["available", availableLabel, availableOn] as const,
          ["unavailable", unavailableLabel, unavailableOn] as const,
        ]),
    ["not-added", gt`Not added`, notAdded] as const,
  ].filter(([, , environments]) => environments.length > 0);
  const statusPopover = (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        closeDelay={100}
        className="max-w-full align-middle"
        render={
          <Button
            size="sm-multiline"
            variant="warning-outline"
            aria-label={gt`${{ source: row.title }}: ${{ platform: entry.label }} ${{ status: statusLabel }}`}
          />
        }
      >
        <span className="min-w-0 text-xs wrap-anywhere">{statusLabel}</span>
      </PopoverTrigger>
      <PopoverPopup side="top" align="end" width="sm" padding="compact">
        <PopoverTitle>
          {partial
            ? gt`${{ platform: entry.label }} available on some`
            : gt`${{ platform: entry.label }} not available`}
        </PopoverTitle>
        {row.shared ? (
          <>
            {uniform && !available && firstReport.reason ? (
              <p className="mt-1 text-xs wrap-anywhere text-muted-foreground">
                {firstReport.reason}
              </p>
            ) : null}
            {several ? (
              <dl className="mt-2 space-y-1.5 text-xs wrap-anywhere">
                {sharedGroups.map(([key, heading, environments]) => (
                  <div key={key}>
                    <dt className="text-muted-foreground">{heading}</dt>
                    {environments.map((environment) => {
                      const reason =
                        key === "unavailable" ? availability(environment)?.reason : undefined;
                      return (
                        <dd key={environment.environmentId}>
                          <span className="block">{environment.label}</span>
                          {reason ? (
                            <span className="block text-muted-foreground">{reason}</span>
                          ) : null}
                        </dd>
                      );
                    })}
                  </div>
                ))}
              </dl>
            ) : null}
          </>
        ) : several ? (
          <dl className="mt-2 grid grid-cols-[2fr_3fr] gap-x-4 gap-y-1 text-xs wrap-anywhere">
            {known.map((environment) => {
              const report = availability(environment);
              return (
                <Fragment key={environment.environmentId}>
                  <dt className="text-muted-foreground">{environment.label}</dt>
                  <dd className={report?.available ? undefined : "text-muted-foreground"}>
                    {report?.available ? availableLabel : (report?.reason ?? unavailableLabel)}
                  </dd>
                </Fragment>
              );
            })}
          </dl>
        ) : (
          <p className="mt-1 text-xs wrap-anywhere text-muted-foreground">
            {firstReport.reason ?? gt`Not set up on this machine.`}
          </p>
        )}
      </PopoverPopup>
    </Popover>
  );
  if (!platformAction) return statusPopover;
  return (
    <div className="inline-flex max-w-full items-center justify-center gap-0.5 align-middle">
      {statusPopover}
      <Button
        size="icon-sm"
        variant="ghost-muted"
        disabled={platformAction.disabled}
        aria-label={platformAction.label}
        aria-haspopup="dialog"
        onClick={platformAction.onClick}
      >
        <SettingsIcon aria-hidden className="size-3.5" />
      </Button>
    </div>
  );
}
