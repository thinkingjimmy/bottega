/**
 * [INPUT]: Scoped provider snapshots and the provider update command.
 * [OUTPUT]: Update checks, eligible provider updates, and single or bulk update actions.
 * [POS]: Shared provider maintenance actions for Settings and the sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useRef, useState } from "react";
import { useMessages, T, useGT } from "gt-react";

import {
  useEnvironmentProvidersIgnoringCheckedAt,
  useEnvironments,
  useProviderUpdateCandidates,
  useUncheckedProviders,
} from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentsWithScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { isProviderUpdateActive } from "@t3tools/client-runtime/provider-update";
import {
  getProviderUpdateRunOutcome,
  getProviderUpdateRunToastView,
  type ProviderUpdateCandidate,
  type ProviderUpdateRun,
  uncheckedProviderNames,
  uncheckedProvidersNote,
  updateProvidersOn,
} from "@t3tools/client-runtime/provider-update-all";
import { Button } from "./ui/button";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
// bottega: Suppress duplicate provider update toasts when the expanded sidebar anchor displays their server outcome.
import { filterProviderRunsForToast } from "~/bottega/sidebar/updates/sidebarUpdateSurface";

// `refreshModels` always drops the server's hour-long latest-version cache. `modelCatalogOnly`
// drops it only when the model manifest changed.
export function useCheckProviderUpdates() {
  const m = useMessages();
  const gt = useGT();
  const { environments } = useEnvironments();
  const manageableIds = useEnvironmentsWithScope(environments, AuthProvidersManageScope);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const inFlight = useRef<Promise<void> | null>(null);

  const check = async (quiet: boolean) => {
    const results = await Promise.all(
      environments
        .filter(
          (environment) =>
            environment.connection.phase === "connected" &&
            manageableIds.has(environment.environmentId),
        )
        .map(async ({ environmentId, label }) => {
          const result = await refreshProviders({
            environmentId,
            // The pushed state lags this reply, so a check that reports failures reads the reply.
            input: { refreshModels: true, ...(quiet ? {} : { omitProviders: false }) },
          });
          if (result._tag !== "Failure") {
            const names = quiet ? "" : uncheckedProviderNames(result.value.providers);
            return { failed: [], unchecked: names === "" ? [] : [`${label}: ${names}`] };
          }
          if (isAtomCommandInterrupted(result)) return null;
          const error = squashAtomCommandFailure(result);
          return {
            failed: [`${label}: ${thrownErrorMessage(error, m) ?? gt`Refresh failed.`}`],
            unchecked: [],
          };
        }),
    );
    const failed = results.flatMap((result) => result?.failed ?? []);
    const lines = [...failed, ...results.flatMap((result) => result?.unchecked ?? [])];
    if (quiet || lines.length === 0) return;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt`Could not check provider updates`,
        description: <span className="whitespace-pre-line">{lines.join("\n")}</span>,
      }),
    );
  };

  // A repeat click must not start a second model rediscovery while one is running.
  return ({ quiet = false }: { readonly quiet?: boolean } = {}) => {
    if (inFlight.current) return inFlight.current;
    const running = check(quiet).finally(() => {
      inFlight.current = null;
    });
    inFlight.current = running;
    return running;
  };
}

export function useProviderUpdates() {
  const m = useMessages();
  const { environments } = useEnvironments();
  const manageableIds = useEnvironmentsWithScope(environments, AuthProvidersManageScope);
  const candidatesByEnvironment = useProviderUpdateCandidates();
  // bottega: Track environments with active provider updates without re-rendering on checkedAt-only refreshes.
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const updateProvider = useAtomCommand(serverEnvironment.updateProvider, {
    reportFailure: false,
  });
  const machines = environments.flatMap((environment) => {
    if (
      environment.connection.phase !== "connected" ||
      !manageableIds.has(environment.environmentId)
    ) {
      return [];
    }
    const candidates = candidatesByEnvironment.get(environment.environmentId) ?? [];
    return candidates.length > 0
      ? [{ environmentId: environment.environmentId, label: environment.label, candidates }]
      : [];
  });

  // bottega: Single and bulk upgrades share the scoped command and result reporting.
  const runUpdate = async (
    { environmentId, label }: Pick<(typeof machines)[number], "environmentId" | "label">,
    candidate: ProviderUpdateCandidate,
  ): Promise<ProviderUpdateRun> => ({
    environmentId,
    machineLabel: label,
    driver: candidate.driver,
    instanceId: candidate.instanceId,
    result: await updateProvider({
      environmentId,
      input: { provider: candidate.driver, instanceId: candidate.instanceId },
    }),
  });

  const report = (runs: ReadonlyArray<ProviderUpdateRun>) => {
    // bottega: Keep toasts for RPC failures that never published server updateState, while suppressing duplicates represented on the visible sidebar anchor.
    const view = getProviderUpdateRunToastView(filterProviderRunsForToast(runs), m);
    if (view) {
      toastManager.add(
        stackedThreadToast({
          ...view,
          description: <span className="whitespace-pre-line">{view.description}</span>,
        }),
      );
    }
  };

  const updateOne = async (environmentId: EnvironmentId, instanceId: ProviderInstanceId) => {
    const machine = machines.find((entry) => entry.environmentId === environmentId);
    const candidate = machine?.candidates.find((entry) => entry.instanceId === instanceId);
    if (!machine || !candidate) return false;
    const run = await runUpdate(machine, candidate);
    report([run]);
    return getProviderUpdateRunOutcome(run).status === "updated";
  };

  const updateAll = async ({
    quiet = false,
    onMachineFinished,
  }: {
    readonly quiet?: boolean;
    readonly onMachineFinished?: (
      environmentId: ProviderUpdateRun["environmentId"],
      runs: readonly ProviderUpdateRun[],
    ) => void;
  } = {}) => {
    const runs = await updateProvidersOn(machines, updateProvider, onMachineFinished);
    if (!quiet) report(runs);
    return runs;
  };

  const updatingEnvironmentIds = new Set<EnvironmentId>();
  for (const [environmentId, entries] of providersByEnvironment) {
    if (entries.some(isProviderUpdateActive)) updatingEnvironmentIds.add(environmentId);
  }
  return { machines, updateOne, updateAll, updatingEnvironmentIds };
}

/** Names the machines whose provider versions could not be checked, or null. */
export function useUncheckedProvidersNote() {
  const m = useMessages();
  const { environments } = useEnvironments();
  const manageableIds = useEnvironmentsWithScope(environments, AuthProvidersManageScope);
  const uncheckedByEnvironment = useUncheckedProviders();
  return uncheckedProvidersNote(
    environments.flatMap(({ environmentId, label, connection }) =>
      connection.phase === "connected" && manageableIds.has(environmentId)
        ? [{ label, names: uncheckedByEnvironment.get(environmentId) ?? "" }]
        : [],
    ),
    m,
  );
}

export function UncheckedProvidersNote() {
  const note = useUncheckedProvidersNote();
  return note === null ? null : <span className="wrap-anywhere">{note}</span>;
}

export function ProviderUpdatesAction() {
  const { machines, updateAll } = useProviderUpdates();
  const pending = useRef(false);
  const [isPending, setIsPending] = useState(false);
  if (machines.length === 0 && !isPending) {
    return null;
  }

  const handleUpdate = async () => {
    if (pending.current) return;
    pending.current = true;
    setIsPending(true);
    await settlePromise(() => updateAll());
    pending.current = false;
    setIsPending(false);
  };

  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={isPending}
          onClick={() => void handleUpdate()}
        >
          {isPending ? <T>Updating…</T> : <T>Update all</T>}
        </Button>
      }
      label={machines.map((machine) => (
        <div key={machine.environmentId}>
          {machine.label}:{" "}
          {machine.candidates
            .map((candidate) => PROVIDER_DISPLAY_NAMES[candidate.driver] ?? candidate.driver)
            .join(", ")}
        </div>
      ))}
    />
  );
}
