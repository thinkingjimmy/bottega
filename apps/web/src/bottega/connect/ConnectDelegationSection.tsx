/**
 * [INPUT]: Unified ConnectDelegationRow list and folded set/disable delegation callbacks.
 * [OUTPUT]: Plain-language "Agent handoff & delegation" controls inside the Connect device detail panel.
 * [POS]: Lets users enable, tune permissions for, reconnect, or turn off cross-computer agent delegation with zero pairing codes across Desktop and Hosted Web.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  delegationIssueLabel,
  previousGrantWarning,
} from "@t3tools/client-runtime/bottega/connect-delegation";
import { AuthMcpClientAccess } from "@t3tools/contracts/auth";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { accessConfig } from "~/components/auth/ConnectAgentSurface";
import { useSettingsSearchTarget } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { peerLinkEnvironment } from "~/state/peerLinks";
import { useEnvironmentQuery } from "~/state/query";
import { cn } from "~/lib/utils";
import {
  DEFAULT_CONNECT_DELEGATION_ACCESS,
  type ConnectDelegationDirectionState,
  type ConnectDelegationRow,
} from "./connectDelegation.logic";

function statusToneClass(health: ConnectDelegationDirectionState["health"]): string {
  switch (health) {
    case "ready":
      return "bg-success";
    case "expiring":
    case "failing":
    case "expired":
    case "unverified":
    case "invalid":
    case "forbidden":
    case "revoked":
      return "bg-warning";
    case "linked-offline":
    case "unreachable":
    case "off":
      return "bg-muted-foreground/45";
  }
}

function DelegationDirectionRow({
  row,
  title,
  offSubtitle,
  busy,
  onSet,
  onDisable,
}: {
  readonly row: ConnectDelegationRow;
  readonly title: string;
  readonly offSubtitle: string;
  readonly busy: boolean;
  readonly onSet: (row: ConnectDelegationRow, access: AuthMcpClientAccess) => Promise<void>;
  readonly onDisable: (row: ConnectDelegationRow) => Promise<void>;
}) {
  const gt = useGT();
  const m = useMessages();
  const { state } = row;

  const statusLabel = (() => {
    switch (state.health) {
      case "ready":
        return gt`Ready`;
      case "expiring":
        return state.expiresInDays !== null
          ? gt`${plural(
              { days: state.expiresInDays },
              {
                one: part`Expires in ${{ days: state.expiresInDays }} day`,
                other: part`Expires in ${{ days: state.expiresInDays }} days`,
              },
            )}`
          : gt`Expiring soon`;
      case "expired":
        return gt`Expired`;
      case "invalid":
      case "unverified":
      case "forbidden":
      case "revoked":
        return delegationIssueLabel(state.health, m);
      case "unreachable":
        return gt`Not answering right now`;
      case "failing":
        return gt`Needs attention`;
      case "linked-offline":
        return gt`Cannot verify delegation right now`;
      case "off":
        return null;
    }
  })();

  const retry = useEnvironmentQuery(
    state.canRetry
      ? peerLinkEnvironment.list({ environmentId: row.sourceEnvironmentId, input: {} })
      : null,
  );
  const currentAccess = state.access ?? DEFAULT_CONNECT_DELEGATION_ACCESS;
  const selectedAccess = accessConfig[currentAccess];

  return (
    <div className="@container border-t border-border/60 px-4 pt-3 pb-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 @md:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="min-w-0 wrap-anywhere">
          <p className="text-xs font-semibold text-foreground">{title}</p>
          {state.enabled && statusLabel !== null ? (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs leading-relaxed text-muted-foreground">
              <span
                aria-hidden="true"
                className={cn("size-1.5 shrink-0 rounded-full", statusToneClass(state.health))}
              />
              <span>{statusLabel}</span>
            </p>
          ) : (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{offSubtitle}</p>
          )}
        </div>

        {state.canRetry ? (
          <Button
            type="button"
            size="xs"
            className="col-span-2 row-start-2 justify-self-start @md:col-span-1 @md:col-start-2 @md:row-start-1"
            variant="outline"
            disabled={busy || retry.isPending}
            onClick={retry.refresh}
          >
            <T>Retry connection</T>
          </Button>
        ) : null}
        {state.canRenew ? (
          <Button
            type="button"
            size="xs"
            className="col-span-2 row-start-2 justify-self-start @md:col-span-1 @md:col-start-2 @md:row-start-1"
            variant="outline"
            disabled={busy}
            onClick={() => void onSet(row, currentAccess)}
          >
            <T>Authorize again</T>
          </Button>
        ) : null}
        <Switch
          className="col-start-2 row-start-1 self-start @md:col-start-3 @md:self-center"
          aria-label={title}
          checked={state.enabled}
          disabled={busy || (state.enabled ? !state.canDisable : !state.canEnable)}
          onCheckedChange={(checked) => {
            if (checked) {
              void onSet(row, currentAccess);
            } else {
              void onDisable(row);
            }
          }}
        />
      </div>

      {state.revocationPending ? (
        <p className="mt-2 text-xs text-warning">{m(previousGrantWarning)}</p>
      ) : null}
      {state.enabled && state.access !== null ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            <T>What agents may do</T>
          </span>
          <Select
            value={state.access}
            disabled={busy || !state.canChangeAccess}
            onValueChange={(next) => {
              if (next !== null && next !== state.access) {
                void onSet(row, next as AuthMcpClientAccess);
              }
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={gt`Agent permission level`}
              className="h-7 w-auto min-w-[152px]"
            >
              <SelectValue>
                <span className="flex items-center gap-1.5">
                  <selectedAccess.icon aria-hidden className="size-3.5 text-muted-foreground" />
                  <span>{m(selectedAccess.label)}</span>
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false}>
              {AuthMcpClientAccess.literals.map((option) => {
                const { label, description, icon: Icon } = accessConfig[option];
                return (
                  <SelectItem key={option} value={option} hideIndicator>
                    <span className="grid min-w-0 gap-0.5 py-0.5">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                        {m(label)}
                      </span>
                      <span className="text-xs leading-4 text-muted-foreground">
                        {m(description)}
                      </span>
                    </span>
                  </SelectItem>
                );
              })}
            </SelectPopup>
          </Select>
        </div>
      ) : null}
    </div>
  );
}

export function ConnectDelegationSection({
  rows,
  onSet,
  onDisable,
}: {
  readonly rows: ReadonlyArray<ConnectDelegationRow>;
  readonly onSet: (row: ConnectDelegationRow, access: AuthMcpClientAccess) => Promise<void>;
  readonly onDisable: (row: ConnectDelegationRow) => Promise<void>;
}) {
  const gt = useGT();
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const sectionTargetRef = useSettingsSearchTarget<HTMLDivElement>("linked-environments");

  if (rows.length === 0) return null;

  const runBusy = async (rowId: string, work: () => Promise<void>) => {
    if (busyRowId !== null) return;
    setBusyRowId(rowId);
    await work().finally(() => setBusyRowId(null));
  };

  const rowTitle = (row: ConnectDelegationRow): string => {
    switch (row.relation) {
      case "host-to-peer":
        return gt`Let agents here use ${{ device: row.targetName }}`;
      case "peer-to-host":
        return gt`Let agents on ${{ device: row.sourceName }} use this computer`;
      case "peer-to-peer":
        return gt`Let agents on ${{ source: row.sourceName }} use ${{ target: row.targetName }}`;
    }
  };

  const rowOffSubtitle = (row: ConnectDelegationRow): string => {
    if (row.state.canEnable) {
      return row.relation === "peer-to-host"
        ? gt`Let agents on ${{ device: row.sourceName }} delegate tasks and move chats here.`
        : gt`Delegate tasks and move chats between computers.`;
    }
    if (!row.directionAllowed) {
      return row.relation === "peer-to-host"
        ? gt`Allow ${{ device: row.sourceName }} to use this computer above first.`
        : gt`Allow this computer to use ${{ device: row.targetName }} above first.`;
    }
    if (!row.targetOnline) {
      return gt`Bring ${{ device: row.targetName }} online to turn this on.`;
    }
    return gt`Unavailable right now.`;
  };

  return (
    <div id="linked-environments" ref={sectionTargetRef} tabIndex={-1} className="outline-none">
      {rows.map((row) => (
        <DelegationDirectionRow
          key={row.id}
          row={row}
          title={rowTitle(row)}
          offSubtitle={rowOffSubtitle(row)}
          busy={busyRowId !== null}
          onSet={(targetRow, access) => runBusy(targetRow.id, () => onSet(targetRow, access))}
          onDisable={(targetRow) => runBusy(targetRow.id, () => onDisable(targetRow))}
        />
      ))}
    </div>
  );
}
