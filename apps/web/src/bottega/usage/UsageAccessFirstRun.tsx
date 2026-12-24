/**
 * [INPUT]: The Usage toolbar, the agents still waiting for a usage access answer, and the report's metric.
 * [OUTPUT]: UsageAccessFirstRun, the Usage report as one card that asks for access before any agent is allowed.
 * [POS]: First-run state of the Usage page; later agents are asked for in the provider list instead.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ReactNode } from "react";
import { T } from "gt-react";

import type { UsageAccessPrompt } from "@t3tools/client-runtime/state/usage-access";
import {
  UsageAccessActions,
  UsageAccessIntro,
  UsageAccessRows,
  UsageAccessTitle,
  useUsageAccessChoices,
} from "~/components/usage/UsageAccessDialog";
import { UsageChartSkeleton } from "./UsageSkeleton";

export function UsageAccessFirstRun({
  toolbar,
  prompts,
  metric,
  hourly,
}: {
  readonly toolbar: ReactNode;
  readonly prompts: readonly UsageAccessPrompt[];
  readonly metric: "cost" | "tokens";
  readonly hourly: boolean;
}) {
  const choices = useUsageAccessChoices(prompts, () => {});
  return (
    <section
      aria-labelledby="usage-access-title"
      className="min-w-0 overflow-hidden rounded-xl border border-border/60 bg-card/40"
    >
      <div className="border-b border-border/60 bg-background px-4 py-3">{toolbar}</div>
      <div className="grid gap-8 p-4 @2xl/usage:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] @2xl/usage:items-center @2xl/usage:p-6">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="usage-access-title" className="text-lg leading-snug font-semibold">
              <UsageAccessTitle />
            </h2>
            <p className="text-sm text-muted-foreground">
              <UsageAccessIntro />
            </p>
          </div>
          <UsageAccessRows
            prompts={prompts}
            declined={choices.declined}
            disabled={choices.saving}
            onToggle={choices.toggle}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="me-auto text-xs text-muted-foreground">
              <T>You can change this later in Agent providers.</T>
            </p>
            <div className="flex shrink-0 gap-2">
              <UsageAccessActions choices={choices} />
            </div>
          </div>
        </div>
        {/* Still, because nothing loads until the question is answered. */}
        <UsageChartSkeleton metric={metric} hourly={hourly} still />
      </div>
    </section>
  );
}
