/**
 * [INPUT]: Project scan, import selection, agent history sources, and import problems.
 * [OUTPUT]: ProjectImportList, ProjectImportProblems, and useImportSourcesLabel.
 * [POS]: Project selection and results shared by Settings and the first-run project step.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { AgentSessionSource } from "@t3tools/contracts/agentSessions";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { msg, T, useGT, useLocale, useMessages, Var, part, plural } from "gt-react";
import { FolderIcon } from "lucide-react";

import { ProviderInstanceIcon } from "../../components/chat/ProviderInstanceIcon";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { ScrollArea } from "../../components/ui/scroll-area";
import { Spinner } from "../../components/ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../components/ui/tooltip";
import { cn } from "../../lib/utils";
import {
  groupOnboardingProjects,
  splitOnboardingProjectPath,
  type OnboardingProjectGroup,
} from "../../onboarding/projectImport.logic";
import type { useProjectScans } from "../../onboarding/useProjectScans";
import { environmentProvidersIgnoringCheckedAtAtom } from "../../state/server";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { toggleAllOnboardingProjects } from "../onboarding/onboardingSteps.logic";
import type { ImportCandidate, ImportProblem, useProjectImport } from "./useProjectImport";

const SCAN_LIMIT_MESSAGE = msg(
  "Scan limit reached. Some projects or conversations may be missing.",
);

export function ProjectImportList({
  environmentId,
  scan,
  projectImport,
}: {
  readonly environmentId: EnvironmentId;
  readonly scan: ReturnType<typeof useProjectScans>[number] | undefined;
  readonly projectImport: ReturnType<typeof useProjectImport>;
}) {
  const gt = useGT();
  const m = useMessages();
  const { label: importSourcesLabel } = useImportSourcesLabel(environmentId);
  const {
    isImporting,
    canWrite,
    candidates,
    isNew,
    recent,
    selected,
    selectedKeys,
    setSelectedKeys,
    visibleImportError,
  } = projectImport;
  if (scan === undefined) return null;
  if (scan.isPending && candidates.length === 0) {
    return (
      <p role="status" className="mx-2.5 flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-3.5" />
        {importSourcesLabel ? (
          <T>
            Looking for projects in your <Var>{importSourcesLabel}</Var> history…
          </T>
        ) : (
          gt`Scanning…`
        )}
      </p>
    );
  }
  const retry = (
    <Button variant="ghost" size="sm" onClick={scan.refresh}>
      <T>Retry</T>
    </Button>
  );
  if (scan.error !== null && candidates.length === 0) {
    return (
      <div
        role="alert"
        className="mx-2.5 flex min-h-10 items-center justify-between gap-3 text-sm text-muted-foreground"
      >
        <span>{gt`Could not check projects. ${{ error: scan.error }}`}</span>
        {retry}
      </div>
    );
  }
  if (candidates.length === 0) {
    return (
      <p className="mx-2.5 text-sm text-muted-foreground" role="status">
        {visibleImportError
          ? m(visibleImportError)
          : scan.data?.truncated
            ? m(SCAN_LIMIT_MESSAGE)
            : gt`No projects found to import.`}
      </p>
    );
  }

  const allKeys = candidates.map((candidate) => candidate.key);
  // The suggestion is recent new projects, else any new ones, else everything listed.
  const fresh = candidates.filter(isNew);
  const defaultKeys = (recent.length > 0 ? recent : fresh.length > 0 ? fresh : candidates).map(
    (candidate) => candidate.key,
  );
  const suggested =
    selected.length === defaultKeys.length && defaultKeys.every((key) => selectedKeys.has(key));
  return (
    <>
      <div className="mx-2.5 flex min-h-8 shrink-0 items-center justify-between gap-3 border-b border-border pb-2">
        <label className="flex items-center gap-3 px-2 text-xs text-muted-foreground">
          <Checkbox
            aria-label={gt`Select all projects`}
            checked={canWrite && selected.length === candidates.length}
            indeterminate={canWrite && selected.length > 0 && selected.length < candidates.length}
            disabled={isImporting || !canWrite}
            onCheckedChange={() => {
              const next = toggleAllOnboardingProjects(selected.length, allKeys);
              setSelectedKeys(new Set(next.keys), { optedOut: next.optedOut });
            }}
          />
          <span role="status" className="tabular-nums">
            {gt`${plural({ selected: selected.length }, { one: part`${{ selected: selected.length }} of ${{ total: candidates.length }} selected`, other: part`${{ selected: selected.length }} of ${{ total: candidates.length }} selected` })}`}
          </span>
        </label>
        {canWrite && !suggested ? (
          <Button
            variant="ghost-muted"
            size="xs"
            disabled={isImporting}
            onClick={() => setSelectedKeys(new Set(defaultKeys))}
          >
            {gt`Use suggested`}
          </Button>
        ) : null}
      </div>
      {canWrite ? (
        <ScrollArea scrollFade chainVerticalScroll className="h-auto min-h-0 shrink">
          <fieldset className="min-w-0 px-2.5 pt-1 pb-2" disabled={isImporting}>
            <ImportCandidateList
              candidates={candidates}
              selectedKeys={selectedKeys}
              onSelectionChange={setSelectedKeys}
            />
          </fieldset>
        </ScrollArea>
      ) : null}
      {scan.data?.truncated ? (
        <p className="mx-2.5 pt-2 text-xs text-muted-foreground" role="status">
          {m(SCAN_LIMIT_MESSAGE)}
        </p>
      ) : null}
      {scan.error !== null ? (
        <div
          role="alert"
          className="mx-2.5 flex shrink-0 items-center justify-between gap-3 pt-2 text-sm text-muted-foreground"
        >
          <span>{gt`Could not check projects again. ${{ error: scan.error }}`}</span>
          {retry}
        </div>
      ) : null}
      {visibleImportError ? (
        <p className="mx-2.5 pt-2 text-sm text-destructive">{m(visibleImportError)}</p>
      ) : null}
    </>
  );
}

function ImportCandidateList({
  candidates,
  selectedKeys,
  onSelectionChange,
}: {
  readonly candidates: ReadonlyArray<ImportCandidate>;
  readonly selectedKeys: ReadonlySet<string>;
  readonly onSelectionChange: (next: ReadonlySet<string>) => void;
}) {
  const gt = useGT();
  const { repositories, other } = groupOnboardingProjects(candidates);
  const setKeys = (keys: ReadonlyArray<string>, checked: boolean) => {
    const next = new Set(selectedKeys);
    for (const key of keys) {
      if (checked) next.add(key);
      else next.delete(key);
    }
    onSelectionChange(next);
  };

  return (
    <>
      {repositories.map((group) => (
        <ImportRepositoryGroup
          key={group.key}
          group={group}
          selectedKeys={selectedKeys}
          onToggle={setKeys}
        />
      ))}
      {other.length > 0 ? (
        <div
          className={
            repositories.length > 0 ? "mt-1 border-t border-dashed border-border pt-1" : undefined
          }
        >
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2 pt-2.5 pb-1 text-xs">
            <FolderIcon className="size-3.5 text-muted-foreground" />
            <span className="text-foreground">{gt`Folders without git`}</span>
            <span className="text-muted-foreground">{gt`They still bring their threads.`}</span>
          </p>
          {other.map((candidate) => (
            <ImportCandidateRow
              key={candidate.key}
              candidate={candidate}
              label={splitOnboardingProjectPath(candidate.path).name}
              checked={selectedKeys.has(candidate.key)}
              onCheckedChange={(checked) => setKeys([candidate.key], checked)}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

// `owner/repo` repeats the owner on every row; the repository's own name is what tells rows apart.
const repositoryName = (label: string) => label.split("/").at(-1) || label;

function ImportRepositoryGroup({
  group,
  selectedKeys,
  onToggle,
}: {
  readonly group: OnboardingProjectGroup<ImportCandidate>;
  readonly selectedKeys: ReadonlySet<string>;
  readonly onToggle: (keys: ReadonlyArray<string>, checked: boolean) => void;
}) {
  const gt = useGT();
  const keys = group.candidates.map((candidate) => candidate.key);
  const selectedCount = keys.filter((key) => selectedKeys.has(key)).length;
  const only = group.candidates[0];
  if (group.candidates.length === 1 && only !== undefined) {
    return (
      <ImportCandidateRow
        candidate={only}
        label={repositoryName(group.label)}
        checked={selectedKeys.has(only.key)}
        onCheckedChange={(checked) => onToggle([only.key], checked)}
      />
    );
  }
  return (
    <>
      <label className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-muted/40 has-disabled:cursor-default">
        <span className="flex h-5 items-center">
          <Checkbox
            aria-label={group.label}
            checked={selectedCount === keys.length}
            indeterminate={selectedCount > 0 && selectedCount < keys.length}
            onCheckedChange={(checked) => onToggle(keys, checked === true)}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="min-w-0 text-sm font-medium break-words">
              {repositoryName(group.label)}
            </span>
            <span className="shrink-0 rounded-full border border-border px-1.5 text-2xs text-muted-foreground">
              {gt`${plural({ count: group.candidates.length }, { one: part`${{ count: group.candidates.length }} checkout`, other: part`${{ count: group.candidates.length }} checkouts` })}`}
            </span>
            <ImportRowAge lastActiveAt={group.lastActiveAt} />
          </span>
          <span className="flex items-center justify-end gap-2 text-2xs text-muted-foreground">
            <ImportRowMeta
              sources={[...new Set(group.candidates.flatMap((candidate) => candidate.sources))]}
              threadCount={group.threadCount}
            />
          </span>
        </span>
      </label>
      {group.candidates.map((candidate) => (
        <ImportCandidateRow
          key={candidate.key}
          candidate={candidate}
          label={splitOnboardingProjectPath(candidate.path).name}
          nested
          checked={selectedKeys.has(candidate.key)}
          onCheckedChange={(checked) => onToggle([candidate.key], checked)}
        />
      ))}
    </>
  );
}

function ProjectPathText({
  path,
  className,
}: {
  readonly path: string;
  readonly className?: string;
}) {
  const { name, parent } = splitOnboardingProjectPath(path);
  return (
    <span className={cn("flex min-w-0 items-baseline font-mono", className)}>
      {parent.length > 0 ? <span className="truncate">{parent}</span> : null}
      <span className="max-w-full shrink-0 truncate">{name}</span>
    </span>
  );
}

function ImportCandidateRow({
  candidate,
  label,
  nested = false,
  checked,
  onCheckedChange,
}: {
  readonly candidate: ImportCandidate;
  readonly label: string;
  readonly nested?: boolean;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-muted/40 has-disabled:cursor-default",
        nested && "pl-9",
      )}
    >
      <span className="flex h-5 items-center">
        <Checkbox checked={checked} onCheckedChange={(value) => onCheckedChange(value === true)} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 text-sm break-words",
              nested ? "text-foreground" : "font-medium",
            )}
          >
            {label}
          </span>
          <ImportRowAge lastActiveAt={candidate.lastActiveAt} />
        </span>
        <span className="flex items-center gap-2 text-2xs text-muted-foreground">
          <Tooltip>
            <TooltipTrigger render={<span className="flex min-w-0 flex-1" />}>
              <ProjectPathText path={candidate.path} />
            </TooltipTrigger>
            <TooltipPopup variant="code">{candidate.path}</TooltipPopup>
          </Tooltip>
          <ImportRowMeta
            sources={nested ? null : candidate.sources}
            threadCount={candidate.threadCount}
          />
        </span>
      </span>
    </label>
  );
}

const IMPORT_SOURCE_NAMES: Record<AgentSessionSource, string> = {
  claudeAgent: "Claude Code",
  codex: "Codex",
  pi: "Pi",
};
// The scan reads only agents that are turned on, so name only those.
export function useImportSourcesLabel(environmentId: EnvironmentId) {
  const providers = useAtomValue(environmentProvidersIgnoringCheckedAtAtom(environmentId));
  const sources = AgentSessionSource.literals.filter((source) =>
    providers?.some((provider) => provider.enabled && provider.driver === source),
  );
  return {
    count: sources.length,
    label: new Intl.ListFormat(useLocale(), { type: "conjunction" }).format(
      sources.map((source) => IMPORT_SOURCE_NAMES[source]),
    ),
  };
}

function ImportRowAge({ lastActiveAt }: { readonly lastActiveAt: string | null }) {
  const messages = useMessages();
  const label = lastActiveAt === null ? "" : formatCompactRelativeTime(lastActiveAt, messages);
  if (!label) return null;
  return (
    <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{label}</span>
  );
}

function ImportRowMeta({
  sources,
  threadCount,
}: {
  readonly sources: ReadonlyArray<AgentSessionSource> | null;
  readonly threadCount: number;
}) {
  const gt = useGT();
  return (
    <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
      {AgentSessionSource.literals
        .filter((source) => sources?.includes(source))
        .map((source) => (
          <span key={source} role="img" aria-label={IMPORT_SOURCE_NAMES[source]}>
            <ProviderInstanceIcon
              driverKind={ProviderDriverKind.make(source)}
              displayName={IMPORT_SOURCE_NAMES[source]}
              iconClassName="size-3"
            />
          </span>
        ))}
      {gt`${plural({ count: threadCount }, { one: part`${{ count: threadCount }} thread`, other: part`${{ count: threadCount }} threads` })}`}
    </span>
  );
}

export function ProjectImportProblems({
  problems,
}: {
  readonly problems: ReadonlyArray<ImportProblem>;
}) {
  const gt = useGT();
  return (
    <ul className="border-b border-border">
      {problems.map((problem) => (
        <li key={problem.key} className="border-t border-border py-2.5">
          <p className="flex justify-between gap-3">
            <span className="min-w-0 text-sm font-medium break-words">{problem.title}</span>
            {problem.skippedThreads ? (
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {gt`${plural({ count: problem.skippedThreads }, { one: part`${{ count: problem.skippedThreads }} thread`, other: part`${{ count: problem.skippedThreads }} threads` })}`}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 text-sm break-words text-muted-foreground">{problem.reason}</p>
          <p className="mt-0.5 truncate font-mono text-2xs text-muted-foreground">{problem.path}</p>
        </li>
      ))}
    </ul>
  );
}
