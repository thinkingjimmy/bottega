/**
 * [INPUT]: The latest cleanup reports and machine labels for the selected scope.
 * [OUTPUT]: StorageCleanupResults with run summaries and outcome filters.
 * [POS]: The report card in the Maintenance cleanup section.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { StorageCleanupReport, StorageCleanupReportEntry } from "@t3tools/contracts/settings";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { visibleLinkedThreads } from "@t3tools/client-runtime/state/threads";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { msg, T, useGT, useMessages, Var, plural, part, type Msg } from "gt-react";
import { useId, useState } from "react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { useNowMinute } from "../../hooks/useNowMinute";
import { formatBytes } from "../../lib/formatBytes";
import { cn } from "../../lib/utils";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { SettingsSearchTarget } from "../../components/settings/settingsLayout";
import { useAnyEnvironmentHiding, useEnvironmentThreadRefs } from "../../state/entities";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { environmentThreadShells } from "../../state/threads";
import { useThreadTitle } from "../../state/threadTitles";
import { buildThreadRouteParams } from "../../threadRoutes";

type CleanupOutcome = StorageCleanupReportEntry["outcome"];
type CleanupFilter = "all" | CleanupOutcome;

const FILTERS = {
  all: { label: msg("All"), empty: msg("Nothing needed cleanup.") },
  removed: { label: msg("Removed"), empty: msg("No items were removed.") },
  kept: { label: msg("Kept"), empty: msg("No items were kept.") },
  failed: { label: msg("Failed"), empty: msg("No items failed to be removed.") },
} satisfies Record<CleanupFilter, { label: string | Msg; empty: string | Msg }>;

const FILTER_ORDER: readonly CleanupFilter[] = ["all", "removed", "kept", "failed"];
const OUTCOME_COLORS = {
  removed: "text-success-foreground",
  kept: "text-muted-foreground",
  failed: "text-destructive",
} satisfies Record<CleanupOutcome, string>;

interface MachineCleanupReport {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly report: StorageCleanupReport;
}

function CleanupRunHeading({
  title,
  report,
  nowMs,
  machine = false,
}: {
  title: string;
  report: StorageCleanupReport | undefined;
  nowMs: number;
  machine?: boolean;
}) {
  const messages = useMessages();
  const Heading = machine ? "h4" : "h3";
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-(--cleanup-inset) pt-3 pb-1">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        <Heading className="text-sm font-medium wrap-anywhere">{title}</Heading>
        {report && (
          <time className="text-xs text-muted-foreground" dateTime={report.finishedAt}>
            {formatRelativeTimeLabel(report.finishedAt, messages, nowMs)}
          </time>
        )}
      </div>
      {report && (
        <p className="text-xs text-muted-foreground">
          <T>
            Space recovered{" "}
            <strong className="font-semibold text-foreground tabular-nums">
              <Var>{formatBytes(report.bytesFreed)}</Var>
            </strong>
          </T>
        </p>
      )}
    </div>
  );
}

function CleanupThread({
  environmentId,
  threadId,
  title,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId | null;
  title: string;
}) {
  const ref = threadId === null ? null : scopeThreadRef(environmentId, threadId);
  // Null for a thread deleted since, which has no page to open.
  const known = useThreadTitle(ref, environmentId);
  if (ref === null || known === null) return title;
  return (
    <Link
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(ref)}
      className="underline underline-offset-2 hover:text-foreground"
    >
      {title}
    </Link>
  );
}

function CleanupResultRow({
  environmentId,
  entry,
  canOpenThread,
  machineLabel,
  totalBytesFreed,
}: {
  environmentId: EnvironmentId;
  entry: StorageCleanupReportEntry;
  canOpenThread: boolean;
  machineLabel: string | undefined;
  totalBytesFreed: number;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const messages = useMessages();
  const name =
    entry.kind === "worktree"
      ? (entry.path?.split(/[\\/]/).findLast(Boolean) ?? gt`Worktrees`)
      : entry.kind === "logs"
        ? gt`Rotated logs`
        : gt`Browser artifacts`;
  const fileCount =
    entry.files !== null && entry.kind !== "worktree"
      ? gt`${plural({ count: entry.files }, { one: part`${{ formatted: entry.files.toLocaleString(locale) }} file`, other: part`${{ formatted: entry.files.toLocaleString(locale) }} files` })}`
      : null;
  const entrySize =
    entry.bytes !== null &&
    (entry.outcome !== "removed" || entry.kind === "worktree" || entry.bytes !== totalBytesFreed)
      ? formatBytes(entry.bytes)
      : null;
  const reason = entry.outcome === "removed" && fileCount !== null ? null : entry.reason;
  const details = [
    { label: gt`Project`, value: entry.projectPath, code: true },
    { label: gt`Folder`, value: entry.path, code: true },
    { label: gt`Thread`, value: entry.threadTitle, code: false },
  ].filter(({ value }) => value);
  const metadata = [
    { key: "machine", text: machineLabel },
    { key: "files", text: fileCount },
    { key: "size", text: entrySize },
  ].filter(({ text }) => text);

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 px-(--cleanup-inset) py-3">
      <div className="min-w-0 space-y-0.5 wrap-anywhere select-text">
        <p className="text-sm font-medium">{name}</p>
        {metadata.length > 0 && (
          <p className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground tabular-nums">
            {metadata.map(({ key, text }) => (
              <span key={key} className="not-first:before:me-1.5 not-first:before:content-['·']">
                {text}
              </span>
            ))}
          </p>
        )}
        {reason && <p className="text-xs text-muted-foreground">{reason}</p>}
        {details.length > 0 && (
          <dl className="space-y-0.5 pt-1 text-xs text-muted-foreground">
            {details.map(({ label, value, code }) => (
              <div key={label} className="flex flex-wrap gap-x-2">
                <dt>{label}</dt>
                <dd className="min-w-0 text-foreground/80">
                  {code ? (
                    <code>{value}</code>
                  ) : label === gt`Thread` && value ? (
                    <CleanupThread
                      environmentId={environmentId}
                      threadId={canOpenThread ? entry.threadId : null}
                      title={value}
                    />
                  ) : (
                    value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <span className={cn("pt-0.5 text-end text-xs font-medium", OUTCOME_COLORS[entry.outcome])}>
        {messages(FILTERS[entry.outcome].label)}
      </span>
    </li>
  );
}

function MachineCleanupResults({
  environmentId,
  label,
  report,
  filter,
  nowMs,
  showMachineHeadings,
}: {
  environmentId: EnvironmentId;
  label: string;
  report: StorageCleanupReport;
  filter: CleanupFilter;
  nowMs: number;
  showMachineHeadings: boolean;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const messages = useMessages();
  const archived = useEnvironmentQuery(
    orchestrationEnvironment.archivedShellSnapshot({ environmentId, input: {} }),
  ).data?.threads;
  const loadedThreadRefs = useEnvironmentThreadRefs(environmentId);
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  const hidingAnywhere = useAnyEnvironmentHiding();
  const loadedIds = new Set(loadedThreadRefs.map((ref) => ref.threadId));
  const archivedIds = archived && new Set(archived.map((thread) => thread.id));
  // The page of an archived or tag-hidden thread only redirects home, so its name is not a link.
  const opens = (id: ThreadId) =>
    (loadedIds.has(id) || archivedIds?.has(id) === false) &&
    visibleLinkedThreads([{ id }], environmentId, loadedThreadRefs, hiddenKeys, hidingAnywhere)
      .length > 0;
  const entries =
    filter === "all" ? report.entries : report.entries.filter((entry) => entry.outcome === filter);
  const omitted = filter === "all" ? report.omittedCount : report.counts[filter] - entries.length;
  return (
    <div>
      {showMachineHeadings && (
        <CleanupRunHeading title={label} report={report} nowMs={nowMs} machine />
      )}
      {entries.length > 0 && (
        <ul role="list" className="divide-y divide-border/50">
          {entries.map((entry, index) => (
            <CleanupResultRow
              key={`${entry.path ?? entry.kind}:${entry.threadId ?? index}`}
              environmentId={environmentId}
              entry={entry}
              canOpenThread={entry.threadId !== null && opens(entry.threadId)}
              machineLabel={showMachineHeadings ? undefined : label}
              totalBytesFreed={report.bytesFreed}
            />
          ))}
        </ul>
      )}
      {omitted > 0 ? (
        <p className="px-(--cleanup-inset) py-3 text-xs text-muted-foreground">
          {gt`${plural({ omitted }, { one: part`${{ environment: label }}: ${{ count: omitted.toLocaleString(locale) }} more result.`, other: part`${{ environment: label }}: ${{ count: omitted.toLocaleString(locale) }} more results.` })}`}
        </p>
      ) : (
        entries.length === 0 && (
          <p className="px-(--cleanup-inset) py-5 text-xs text-muted-foreground">
            {messages(FILTERS[filter].empty)}
          </p>
        )
      )}
    </div>
  );
}

export function StorageCleanupResults({
  reports,
  showMachineHeadings,
}: {
  reports: readonly MachineCleanupReport[];
  showMachineHeadings: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const nowMinute = useNowMinute();
  const nowMs = Date.parse(`${nowMinute}:00.000Z`);
  const groupName = useId();
  const [filter, setFilter] = useState<CleanupFilter>("all");
  return (
    <SettingsSearchTarget
      id="storage-cleanup-last-run"
      className="[--cleanup-inset:calc(--spacing(3)-1px)] sm:[--cleanup-inset:calc(--spacing(4)-1px)]"
    >
      <CleanupRunHeading
        title={gt`Last run`}
        report={showMachineHeadings ? undefined : reports[0]?.report}
        nowMs={nowMs}
      />
      <search className="block px-(--cleanup-inset)">
        <fieldset className="flex min-w-0 flex-wrap gap-x-5">
          <legend className="sr-only">{gt`Filter cleanup results`}</legend>
          {FILTER_ORDER.map((outcome) => {
            const id = `${groupName}-${outcome}`;
            return (
              <div key={outcome} className="relative">
                <input
                  className="peer sr-only"
                  type="radio"
                  id={id}
                  name={groupName}
                  value={outcome}
                  checked={filter === outcome}
                  onChange={() => setFilter(outcome)}
                />
                <label
                  htmlFor={id}
                  className="flex min-h-8 cursor-pointer items-center border-b-2 border-transparent text-xs text-muted-foreground hover:text-foreground peer-checked:border-foreground peer-checked:font-semibold peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-ring pointer-coarse:min-h-12"
                >
                  {messages(FILTERS[outcome].label)}
                </label>
              </div>
            );
          })}
        </fieldset>
      </search>
      <div className="divide-y divide-border/50 border-t border-border/50" aria-live="polite">
        {reports.map(({ environmentId, label, report }) => (
          <MachineCleanupResults
            key={environmentId}
            environmentId={environmentId}
            label={label}
            report={report}
            filter={filter}
            nowMs={nowMs}
            showMachineHeadings={showMachineHeadings}
          />
        ))}
      </div>
    </SettingsSearchTarget>
  );
}
