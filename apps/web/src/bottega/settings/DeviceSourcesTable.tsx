/**
 * [INPUT]: Device source summaries, scoped environment lists, platform reports, optional platform-column actions, and row actions.
 * [OUTPUT]: Multi-environment table row preparation (per-machine local rows + shared coverage) and the DeviceSourcesTable component.
 * [POS]: Owns Bottega's Device Sources table layout and multi-environment adaptation for DeviceSourcesSettings.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  DevicePlatform,
  DevicePlatformAvailability,
  EasDeviceHostConfig,
  SimlockDeviceHostConfig,
  SshDeviceHostConfig,
} from "@t3tools/contracts/device";
import { Fragment, useId, type ReactNode } from "react";
import { T, useGT } from "gt-react";
import {
  CheckIcon,
  CircleAlertIcon,
  CircleSlashIcon,
  MoreVertical,
  PencilIcon,
  SettingsIcon,
} from "lucide-react";

import { AndroidIcon, AppleIcon } from "../../components/Icons";
import { groupDeviceHosts } from "../../components/settings/deviceHostsSettings.logic";
import { settingsScopeEnvironmentLabel } from "../../components/settings/settingsScopeAxis";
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

export interface SourceEnvironmentDisplay {
  readonly label: string;
  readonly members?: ReadonlyArray<string> | undefined;
  readonly connected?: boolean | undefined;
}

export interface SourceRow {
  readonly key: string;
  readonly title: string;
  readonly kind?: string;
  readonly description: ReactNode;
  readonly detail?: ReactNode;
  readonly environment?: SourceEnvironmentDisplay | undefined;
  readonly environments: ReadonlyArray<SourceEnvironment>;
  /** Shared accounts and hosts can report the same reason to every environment. */
  readonly shared: boolean;
  readonly actions?: SourceActions;
  readonly platformActions?: Readonly<Partial<Record<DevicePlatform, SourcePlatformAction>>>;
}

interface ScopedEnvironmentSummary {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly displayUrl: string | null;
}

interface ConnectedEnvironmentSummary extends ScopedEnvironmentSummary {
  readonly serverConfig?:
    | {
        readonly environment: {
          readonly platform?: { readonly os?: string };
          readonly capabilities: { readonly localAndroidAvdDirectory?: boolean };
        };
        readonly settings: {
          readonly deviceHosts?: ReadonlyArray<SshDeviceHostConfig>;
          readonly easDeviceHosts?: ReadonlyArray<EasDeviceHostConfig>;
          readonly simlockDeviceHosts?: ReadonlyArray<SimlockDeviceHostConfig>;
          readonly localAndroidAvdDirectory: string;
        };
      }
    | null
    | undefined;
}

function summarizeSharedSourceEnvironments(
  holderLabels: ReadonlyArray<string>,
  totalEnvironments: number,
  gt: ReturnType<typeof useGT>,
): SourceEnvironmentDisplay | undefined {
  if (holderLabels.length === 0) return undefined;
  if (holderLabels.length === 1) {
    return { label: holderLabels[0]! };
  }
  if (holderLabels.length >= totalEnvironments && totalEnvironments > 1) {
    return { label: gt`All (${{ count: holderLabels.length }})`, members: holderLabels };
  }
  return {
    label: gt`${{ count: holderLabels.length }} of ${{ total: totalEnvironments }}`,
    members: holderLabels,
  };
}

function collectSharedSourceHolders(
  connectedMembers: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly settings:
      | NonNullable<ConnectedEnvironmentSummary["serverConfig"]>["settings"]
      | undefined;
  }>,
): ReadonlyMap<string, ReadonlyArray<string>> {
  const sharedHolders = new Map<string, ReadonlyArray<string>>();
  const grouped = groupDeviceHosts(
    connectedMembers.map((member) => ({
      environmentId: member.environmentId,
      label: member.label,
      hosts: member.settings?.deviceHosts ?? [],
    })),
  );
  const sshGroups =
    grouped ??
    connectedMembers.flatMap((member) =>
      (member.settings?.deviceHosts ?? []).map((host) => ({
        host,
        members: [{ environmentId: member.environmentId, label: member.label, host }],
      })),
    );
  for (const group of sshGroups) {
    sharedHolders.set(
      `ssh:${group.host.id}:${group.members.map((member) => member.environmentId).join(",")}`,
      group.members.map((member) => member.label),
    );
  }
  for (const [prefix, listHosts] of [
    ["eas", (member: (typeof connectedMembers)[number]) => member.settings?.easDeviceHosts ?? []],
    [
      "simlock",
      (member: (typeof connectedMembers)[number]) => member.settings?.simlockDeviceHosts ?? [],
    ],
  ] as const) {
    const holdersByHostId = new Map<string, string[]>();
    for (const member of connectedMembers) {
      for (const host of listHosts(member)) {
        const list = holdersByHostId.get(host.id);
        if (list) list.push(member.label);
        else holdersByHostId.set(host.id, [member.label]);
      }
    }
    for (const [hostId, labels] of holdersByHostId) {
      sharedHolders.set(`${prefix}:${hostId}`, labels);
    }
  }
  return sharedHolders;
}

export function prepareDeviceSourcesTable<TEnvironment extends ConnectedEnvironmentSummary>(
  params: {
    readonly rows: ReadonlyArray<SourceRow>;
    readonly environments: ReadonlyArray<ScopedEnvironmentSummary>;
    readonly connectedEnvironments: ReadonlyArray<TEnvironment>;
    readonly rowPropsFor: (
      environment: TEnvironment | undefined,
      environmentLabel?: string,
    ) => Pick<SourceRow, "detail" | "platformActions">;
  },
  gt: ReturnType<typeof useGT>,
): {
  readonly rows: ReadonlyArray<SourceRow>;
  readonly showEnvironmentColumn: boolean;
} {
  const showEnvironmentColumn = params.environments.length > 1;
  if (!showEnvironmentColumn) {
    return {
      showEnvironmentColumn: false,
      rows: params.rows.map((row) =>
        row.key === "local"
          ? { ...row, ...params.rowPropsFor(params.connectedEnvironments[0]) }
          : row,
      ),
    };
  }
  const connectedMembers = params.connectedEnvironments.map((environment) => ({
    environment,
    environmentId: environment.environmentId,
    label: settingsScopeEnvironmentLabel(environment, params.environments),
    settings: environment.serverConfig?.settings,
  }));
  const sharedHolders = collectSharedSourceHolders(connectedMembers);
  return {
    showEnvironmentColumn: true,
    rows: params.rows.flatMap((row): ReadonlyArray<SourceRow> => {
      if (row.key === "local") {
        const reportById = new Map(
          row.environments.map((report) => [report.environmentId, report] as const),
        );
        return connectedMembers.map((member) => {
          const report = reportById.get(member.environmentId);
          return {
            key: `local:${member.environmentId}`,
            shared: false,
            title: row.title,
            description: gt`Simulators and emulators installed on this environment's machine.`,
            environment: { label: member.label, connected: true },
            ...params.rowPropsFor(member.environment, member.label),
            environments: report ? [report] : [],
          };
        });
      }
      const holderLabels =
        sharedHolders.get(row.key) ??
        row.environments
          .filter((environment) => environment.added)
          .map((environment) => environment.label);
      return [
        {
          ...row,
          environment: summarizeSharedSourceEnvironments(
            holderLabels,
            params.environments.length,
            gt,
          ),
        },
      ];
    }),
  };
}

const PLATFORMS = [
  { platform: "ios", label: "iOS", Icon: AppleIcon },
  { platform: "android", label: "Android", Icon: AndroidIcon },
] as const;

export function DeviceSourcesTable({
  rows,
  showEnvironmentColumn = false,
}: {
  rows: ReadonlyArray<SourceRow>;
  showEnvironmentColumn?: boolean;
}) {
  const gt = useGT();
  return (
    <div className="@container">
      <table className="w-full table-fixed border-separate border-spacing-0 text-xs">
        <caption className="sr-only">{gt`Device sources`}</caption>
        <colgroup>
          <col />
          {showEnvironmentColumn ? (
            <col className="w-28 @min-[42rem]:w-32 @max-[36rem]:hidden" />
          ) : null}
          <col className="w-22 @min-[32rem]:w-32 @max-[18rem]:w-14" />
          <col className="w-22 @min-[32rem]:w-32 @max-[18rem]:w-14" />
          <col className="w-16 @min-[32rem]:w-20 pointer-coarse:w-22" />
        </colgroup>
        <thead
          className={cn(
            "text-muted-foreground [&_th]:bg-muted/50 [&_th]:py-2 [&_th]:font-medium",
            rows.length > 0 && "[&_th]:border-b [&_th]:border-border/60",
          )}
        >
          <tr>
            <th
              scope="col"
              className={cn(
                "rounded-ss-xl px-3 text-start sm:px-4",
                rows.length === 0 && "rounded-es-xl",
              )}
            >
              {gt({ context: "device source table column" })`Source`}
            </th>
            {showEnvironmentColumn ? (
              <th scope="col" className="px-2 text-start @max-[36rem]:hidden">
                {gt({ context: "device source table column" })`Environment`}
              </th>
            ) : null}
            {PLATFORMS.map(({ platform, label, Icon }) => (
              <th key={platform} scope="col" className="px-0.5 text-center">
                <span className="inline-flex items-center gap-0.5 align-middle @min-[22rem]:gap-1">
                  <Icon className="size-3 shrink-0 @min-[22rem]:size-3.5 @max-[18rem]:hidden" />
                  {label}
                </span>
              </th>
            ))}
            <th
              scope="col"
              className={cn(
                "rounded-se-xl px-0.5 text-center wrap-anywhere",
                rows.length === 0 && "rounded-ee-xl",
              )}
            >
              {gt`Actions`}
            </th>
          </tr>
        </thead>
        <tbody className="[&>tr+tr>*]:border-t [&>tr+tr>*]:border-border/60">
          {rows.map((row) => (
            <DeviceSourceTableRow
              key={row.key}
              row={row}
              showEnvironmentColumn={showEnvironmentColumn}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeviceSourceTableRow({
  row,
  showEnvironmentColumn,
}: {
  row: SourceRow;
  showEnvironmentColumn: boolean;
}) {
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
          {showEnvironmentColumn && row.environment ? (
            <EnvironmentLabel environment={row.environment} inline />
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
      {showEnvironmentColumn ? (
        <td className="px-2 py-2 text-start align-middle @max-[36rem]:hidden">
          {row.environment ? <EnvironmentLabel environment={row.environment} /> : null}
        </td>
      ) : null}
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

function EnvironmentLabel({
  environment,
  inline = false,
}: {
  environment: SourceEnvironmentDisplay;
  inline?: boolean;
}) {
  const gt = useGT();
  const content =
    environment.members && environment.members.length > 1 ? (
      <Popover>
        <PopoverTrigger
          openOnHover
          delay={150}
          closeDelay={100}
          render={
            <InlineButton
              tone="muted"
              touchTarget={inline ? undefined : "padded"}
              className="max-w-full [--inline-button-text-align:start] [--inline-button-white-space:normal]"
            />
          }
        >
          <span className="min-w-0 wrap-anywhere">{environment.label}</span>
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" width="sm" padding="compact">
          <PopoverTitle>{gt`Environments`}</PopoverTitle>
          <ul className="mt-1.5 space-y-1 text-xs wrap-anywhere text-muted-foreground">
            {environment.members.map((member) => (
              <li key={member}>{member}</li>
            ))}
          </ul>
        </PopoverPopup>
      </Popover>
    ) : (
      <>
        {environment.connected ? (
          <span aria-hidden className="mt-[5px] size-1.5 shrink-0 rounded-full bg-success" />
        ) : null}
        <span className="min-w-0 wrap-anywhere">{environment.label}</span>
      </>
    );

  if (inline) {
    return (
      <span className="inline-flex max-w-full items-start gap-1 rounded border border-border/70 bg-muted/50 px-1.5 py-px text-2xs leading-4 text-muted-foreground @min-[36rem]:hidden">
        {content}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-start gap-1.5 align-middle text-xs leading-4",
        environment.connected ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {content}
    </span>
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
            className={cn(
              "min-w-0 truncate text-xs @max-[32rem]:hidden",
              !platformAction.customized && "font-normal",
            )}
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
      <span className="inline-flex max-w-full items-center justify-center gap-1 align-middle text-muted-foreground">
        <CheckIcon aria-hidden className="size-3.5 shrink-0 text-success-foreground" />
        <span className="min-w-0 leading-tight">{availableLabel}</span>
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
            variant={partial ? "ghost-warning" : "ghost-muted"}
            aria-label={gt`${{ source: row.title }}: ${{ platform: entry.label }} ${{ status: statusLabel }}`}
          />
        }
      >
        {partial ? (
          <CircleAlertIcon aria-hidden className="size-3.5 shrink-0 text-warning-foreground" />
        ) : (
          <CircleSlashIcon aria-hidden className="size-3.5 shrink-0 opacity-65" />
        )}
        <span
          className={cn(
            "min-w-0 text-xs leading-tight font-normal",
            partial && "text-warning-foreground",
          )}
        >
          {statusLabel}
        </span>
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
        size="icon-xs"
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
