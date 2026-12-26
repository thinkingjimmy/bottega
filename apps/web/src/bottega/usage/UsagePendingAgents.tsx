/**
 * [INPUT]: Agents added after usage access was first allowed, and whether the report is refreshing.
 * [OUTPUT]: UsagePendingAgents, switch rows under the counted providers that allow or ignore each agent.
 * [POS]: The Usage summary's answer for new agents, so the agents already allowed stay visible.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  withProviderUsageAccess,
  type ProviderUsageAccess,
} from "@t3tools/contracts/providerInstance";
import {
  type UsageAccessPrompt,
  usageAccessReadsLabel,
} from "@t3tools/client-runtime/state/usage-access";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { part, plural, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { InlineButton } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { usePromptLabels } from "~/components/usage/UsageAccessDialog";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

// Past this many, the rest fold so the summary never grows taller than the chart.
const UNFOLDED_LIMIT = 3;
const FOLDED_COUNT = 2;

type Agent = ReturnType<typeof usePromptLabels>[number];

/** Saves one answer per agent. Each environment rewrites the instance from its own saved settings. */
function useSaveUsageAccess() {
  const gt = useGT();
  const mutateProviderInstance = useAtomCommand(serverEnvironment.mutateProviderInstance, {
    reportFailure: false,
  });
  return async (prompts: readonly UsageAccessPrompt[], access: ProviderUsageAccess) => {
    const configs = prompts.map((prompt) =>
      appAtomRegistry.get(serverEnvironment.configValueAtom(prompt.environmentId)),
    );
    if (configs.some((config) => config === null)) {
      toastManager.add({ type: "error", title: gt`Could not save usage access` });
      return false;
    }
    const results = await Promise.all(
      prompts.map((prompt, index) =>
        mutateProviderInstance({
          environmentId: prompt.environmentId,
          input: {
            patch: {},
            providerInstanceMutation: {
              operation: "upsert",
              instanceId: prompt.instanceId,
              instance: withProviderUsageAccess(
                configs[index]?.settings.providerInstances[prompt.instanceId],
                prompt.driver,
                access,
              ),
            },
          },
        }),
      ),
    );
    const failure = results.find(
      (result) => result._tag === "Failure" && !isAtomCommandInterrupted(result),
    );
    if (failure !== undefined && failure._tag === "Failure") {
      const cause = squashAtomCommandFailure(failure);
      toastManager.add({
        type: "error",
        title: gt`Could not save usage access`,
        ...(cause instanceof Error ? { description: cause.message } : {}),
      });
      return false;
    }
    return true;
  };
}

export function UsagePendingAgents({
  prompts,
  refreshing,
}: {
  readonly prompts: readonly UsageAccessPrompt[];
  readonly refreshing: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const save = useSaveUsageAccess();
  const pending = usePromptLabels(prompts);
  const [saving, setSaving] = useState<ReadonlySet<string>>(() => new Set());
  // Allowed agents hold a placeholder row until the report's next scan has their figures.
  const [allowed, setAllowed] = useState<readonly Agent[]>([]);
  const [wasRefreshing, setWasRefreshing] = useState(refreshing);
  const [expanded, setExpanded] = useState(false);
  if (refreshing !== wasRefreshing) {
    setWasRefreshing(refreshing);
    if (!refreshing) setAllowed([]);
  }

  const answer = async (agents: readonly Agent[], access: ProviderUsageAccess) => {
    const keys = agents.map((agent) => agent.key);
    setSaving((current) => new Set([...current, ...keys]));
    const saved = await save(
      agents.map((agent) => agent.prompt),
      access,
    );
    setSaving((current) => new Set([...current].filter((key) => !keys.includes(key))));
    if (saved && access === "allowed") setAllowed((current) => [...current, ...agents]);
  };

  const pendingKeys = new Set(pending.map((agent) => agent.key));
  const placeholders = allowed.filter((agent) => !pendingKeys.has(agent.key));
  if (pending.length === 0 && placeholders.length === 0) return null;

  const spansEnvironments = new Set(prompts.map((prompt) => prompt.environmentId)).size > 1;
  const folded = pending.length > UNFOLDED_LIMIT && !expanded;
  const visible = folded ? pending.slice(0, FOLDED_COUNT) : pending;
  const hidden = pending.slice(FOLDED_COUNT);

  return (
    <>
      {placeholders.map((agent) => (
        <div key={agent.key} aria-busy className="flex flex-col gap-1.5">
          <div className="flex min-h-5 items-center justify-between gap-4">
            <span className="flex min-w-0 items-center gap-2 text-sm text-foreground">
              <ProviderInstanceIcon
                driverKind={agent.prompt.driver}
                displayName={agent.label}
                accentColor={agent.accentColor}
                iconClassName="size-4"
              />
              <span className="truncate">{agent.label}</span>
            </span>
            <Skeleton className="h-3.5 w-14" />
          </div>
          <Skeleton className="h-3 w-40" />
        </div>
      ))}
      {pending.length === 0 ? null : (
        <section
          aria-label={gt`Agents not counted yet`}
          className="flex flex-col gap-4 border-t border-border/60 pt-4"
        >
          {pending.length > 1 ? (
            <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
              <span>
                {gt`${plural({ count: pending.length }, { one: part`${{ count: pending.length }} new agent not counted`, other: part`${{ count: pending.length }} new agents not counted` })}`}
              </span>
              <InlineButton
                disabled={pending.some((agent) => saving.has(agent.key))}
                onClick={() => void answer(pending, "allowed")}
              >
                {gt`Turn all on`}
              </InlineButton>
            </div>
          ) : null}
          {visible.map((agent) => (
            <div key={agent.key} className="flex flex-col gap-1">
              <div className="flex min-h-5 items-center justify-between gap-4">
                <span className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                  <ProviderInstanceIcon
                    driverKind={agent.prompt.driver}
                    displayName={agent.label}
                    accentColor={agent.accentColor}
                    iconClassName="size-4 opacity-50 grayscale"
                  />
                  <span className="truncate">{agent.label}</span>
                  {spansEnvironments ? (
                    <span className="truncate text-xs">{agent.prompt.environmentLabel}</span>
                  ) : null}
                </span>
                <Switch
                  size="sm"
                  checked={false}
                  disabled={saving.has(agent.key)}
                  aria-label={gt`Count ${{ agent: agent.label }} usage`}
                  onCheckedChange={(checked) => {
                    if (checked) void answer([agent], "allowed");
                  }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {gt`Turn on to count its usage`} · {usageAccessReadsLabel(agent.prompt.driver, m)} ·{" "}
                <InlineButton
                  tone="muted"
                  disabled={saving.has(agent.key)}
                  onClick={() => void answer([agent], "denied")}
                >
                  {gt({ context: "decline a request" })`Ignore`}
                </InlineButton>
              </p>
            </div>
          ))}
          {pending.length > UNFOLDED_LIMIT ? (
            <p className="text-xs">
              <InlineButton
                tone="muted"
                aria-expanded={!folded}
                onClick={() => setExpanded(folded)}
              >
                {folded
                  ? gt`${{ count: hidden.length }} more: ${{ names: hidden.map((agent) => agent.label).join(", ") }}`
                  : gt`Show fewer`}
              </InlineButton>
            </p>
          ) : null}
        </section>
      )}
    </>
  );
}
