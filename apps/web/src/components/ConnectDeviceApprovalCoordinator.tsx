import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useNavigate } from "@tanstack/react-router";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthAccessWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
// bottega: Device sign-ins are separate from pending access requests.
import { DeviceNoticeWatcher, DeviceNoticeToast } from "~/bottega/connect/DeviceNotices";
import { useAtomValue } from "@effect/atom-react";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, useRef, useState } from "react";
import { useMessages, getMessages, msg } from "gt-react";

import { authEnvironment } from "../state/auth";
import { environmentPresentations } from "../state/presentation";
import { useEnvironmentQuery } from "../state/query";
import { useEnvironmentsWithScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { describeConnectDeviceClient } from "./settings/ConnectionsSettings.logic";
import { toastManager } from "./ui/toast";
import { stackedThreadToast } from "./ui/toastHelpers";
// bottega: Mark the approval toast description private so Broadcast mode hides the verification code.
import { connectDeviceApprovalToastDescription } from "~/bottega/toast/connectDeviceApprovalToast";

interface ManagedHost {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly approvalRequired: boolean;
}

const connectedManagedHostsAtom = Atom.make((get) => {
  const next: Array<ManagedHost> = [];
  for (const [environmentId, presentation] of get(environmentPresentations.presentationsAtom)) {
    if (presentation.connection.phase !== "connected" || !presentation.serverConfig) {
      continue;
    }
    next.push({
      environmentId,
      label: presentation.entry.target.label,
      approvalRequired: presentation.serverConfig.settings.requireConnectDeviceApproval,
    });
  }
  const previous = Option.getOrNull(get.self<ReadonlyArray<ManagedHost>>());
  if (
    previous !== null &&
    previous.length === next.length &&
    next.every(
      (host, index) =>
        host.environmentId === previous[index]!.environmentId &&
        host.label === previous[index]!.label &&
        host.approvalRequired === previous[index]!.approvalRequired,
    )
  ) {
    return previous;
  }
  return next;
}).pipe(Atom.withLabel("web-connect-device-managed-hosts"));

/**
 * Asks whoever can approve to look at Bottega Connect devices waiting on an environment, and tells
 * them about devices that got in without approval.
 */
export function ConnectDeviceApprovalCoordinator() {
  const connected = useAtomValue(connectedManagedHostsAtom);
  const managed = useEnvironmentsWithScope(connected, AuthAccessWriteScope);
  const hosts = connected.filter((host) => managed.has(host.environmentId));
  return (
    <>
      {hosts.map((host) =>
        host.approvalRequired ? (
          <ConnectDeviceRequestToasts
            key={host.environmentId}
            environmentId={host.environmentId}
            environmentLabel={host.label}
          />
        ) : null,
      )}
      {/* bottega: Approval policy changes never hide a previous unapproved login. */}
      {hosts.map((host) => (
        <DeviceNoticeWatcher key={host.environmentId} {...host} />
      ))}
      <DeviceNoticeToast />
    </>
  );
}

/** Reports a failed command and says whether it failed, so its request can be offered again. */
async function reportFailure(
  title: string,
  action: () => Promise<AtomCommandResult<unknown, unknown>>,
): Promise<boolean> {
  const m = await getMessages();
  const result = await action();
  if (result._tag !== "Failure") return false;
  if (!isAtomCommandInterrupted(result)) {
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
      }),
    );
  }
  return true;
}

function ConnectDeviceRequestToasts({
  environmentId,
  environmentLabel,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
}) {
  const m = useMessages();
  const navigate = useNavigate();
  const access = useEnvironmentQuery(authEnvironment.accessChanges({ environmentId, input: null }));
  const approve = useAtomCommand(authEnvironment.approveConnectDevice, { reportFailure: false });
  const deny = useAtomCommand(authEnvironment.revokePairingLink, { reportFailure: false });
  const toasts = useRef(new Map<string, { toastId: string; renderedKey: string }>());
  const [, setRetryGeneration] = useState(0);
  // A failed approve or deny forgets its toast and re-renders, so the request is offered again.
  const settle = async (id: string, failed: Promise<boolean>) => {
    if (!(await failed)) return;
    toasts.current.delete(id);
    setRetryGeneration((generation) => generation + 1);
  };

  const requests =
    access.data?.type === "snapshot"
      ? access.data.payload.pairingLinks.flatMap((link) =>
          link.connectDeviceRequest
            ? [{ id: link.id, request: link.connectDeviceRequest, expiresAt: link.expiresAt }]
            : [],
        )
      : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens, updates and closes imperative toastManager toasts to match the pending requests
  useEffect(() => {
    if (requests === null) return;
    // The server publishes no event when a request expires, so the toast ends itself then.
    const now = Date.now();
    const live = requests.flatMap((entry) => {
      const remainingMs = DateTime.toEpochMillis(entry.expiresAt) - now;
      return remainingMs > 0 ? [{ ...entry, remainingMs }] : [];
    });
    const pendingIds = new Set(live.map(({ id }) => id));
    for (const [id, tracked] of toasts.current) {
      if (pendingIds.has(id)) continue;
      toastManager.close(tracked.toastId);
      toasts.current.delete(id);
    }
    for (const { id, request, remainingMs } of live) {
      const device = describeConnectDeviceClient(request, m);
      const renderedKey = `${request.verificationCode}:${device}`;
      const tracked = toasts.current.get(id);
      if (tracked?.renderedKey === renderedKey) continue;
      const close = () => {
        const current = toasts.current.get(id);
        if (current) toastManager.close(current.toastId);
      };
      const options = stackedThreadToast({
        type: "info",
        title: m(msg`A device wants to connect to ${{ environmentLabel }}`),
        // bottega: Mark the approval toast description private so Broadcast mode hides the verification code.
        description: connectDeviceApprovalToastDescription(device, request.verificationCode, m),
        timeout: remainingMs,
        actionProps: {
          children: m(msg("Approve")),
          onClick: () => {
            close();
            void settle(
              id,
              reportFailure(m(msg("Could not approve the device")), () =>
                approve({ environmentId, input: { pairingLinkId: id } }),
              ),
            );
          },
        },
        data: {
          hideCopyButton: true,
          secondaryActionProps: {
            children: m(msg("Deny")),
            onClick: () => {
              close();
              void settle(
                id,
                reportFailure(m(msg("Could not deny the device")), () =>
                  deny({ environmentId, input: { id } }),
                ),
              );
            },
          },
          additionalActions: [
            {
              id: "review",
              props: {
                children: m(msg({ context: "verb, opens the device in settings" })`Review`),
                onClick: () =>
                  void navigate({ to: "/settings/access", search: { machine: environmentId } }),
              },
            },
          ],
        },
      });
      if (tracked) {
        toastManager.update(tracked.toastId, options);
        toasts.current.set(id, { toastId: tracked.toastId, renderedKey });
      } else {
        toasts.current.set(id, { toastId: toastManager.add(options), renderedKey });
      }
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes this environment's imperative toasts when it stops needing approval
  useEffect(() => {
    const tracked = toasts.current;
    return () => {
      for (const { toastId } of tracked.values()) toastManager.close(toastId);
      tracked.clear();
    };
  }, []);

  return null;
}
