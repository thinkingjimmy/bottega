/**
 * [INPUT]: The current manifest, host ceilings and persisted per-project answers.
 * [OUTPUT]: Effective and unanswered directory rules, plus non-destructive consent updates.
 * [POS]: Shared by project install previews, confirmation and runtime authorization.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  appDirectoryContains,
  type AppProjectFiles,
  type ProjectWriteLimit,
  type ProjectDirectoryRule,
} from "@t3tools/contracts/bottega";

type Limits = readonly ProjectWriteLimit[];
export interface ProjectDecisions {
  readonly policy?: { readonly approved: Limits; readonly reviewed: Limits } | undefined;
  readonly reads: readonly string[];
  readonly writes: readonly string[];
  readonly deniedReads: readonly string[];
  readonly deniedWrites: readonly string[];
  readonly viewOnly: boolean;
}
const empty: ProjectDecisions = {
  reads: [],
  writes: [],
  deniedReads: [],
  deniedWrites: [],
  viewOnly: false,
};
const covers = (roots: readonly string[], directory: string) =>
  roots.some((root) => appDirectoryContains(root, directory));
const depth = (directory: string) => (directory === "." ? 0 : directory.split("/").length);
function decision(allowed: readonly string[], denied: readonly string[], directory: string) {
  const nearest = (roots: readonly string[]) =>
    roots.reduce(
      (value, root) =>
        appDirectoryContains(root, directory) ? Math.max(value, depth(root)) : value,
      -1,
    );
  const positive = nearest(allowed),
    negative = nearest(denied);
  return Math.max(positive, negative) < 0 ? undefined : positive > negative;
}

// Directory consent and operation limits are independent. Rejection of a
// larger ceiling records what was shown while preserving the smaller approval.
function intersection(a: ProjectWriteLimit, b: ProjectWriteLimit): ProjectWriteLimit[] {
  if (
    a.operation !== b.operation ||
    !appDirectoryContains(a.directory, b.directory) ||
    (a.direct && a.directory !== b.directory)
  )
    return [];
  const extensions = !a.extensions.length
    ? b.extensions
    : !b.extensions.length
      ? a.extensions
      : a.extensions.filter((ext) => b.extensions.includes(ext));
  if (a.extensions.length && b.extensions.length && !extensions.length) return [];
  return [
    { ...b, direct: a.direct || b.direct, maxBytes: Math.min(a.maxBytes, b.maxBytes), extensions },
  ];
}
export function approvedLimits(limits: Limits, prior: ProjectDecisions) {
  const granted = prior.policy?.approved;
  return !granted
    ? limits
    : limits.flatMap((limit) =>
        granted.flatMap((old) =>
          appDirectoryContains(limit.directory, old.directory)
            ? intersection(limit, old)
            : intersection(old, limit),
        ),
      );
}

export function additionalLimits(limits: Limits, reviewed?: Limits) {
  return !reviewed
    ? []
    : limits.filter(
        (limit) =>
          !reviewed.some((old) =>
            intersection(old, limit).some(
              (common) =>
                common.direct === limit.direct &&
                common.maxBytes === limit.maxBytes &&
                (!limit.extensions.length
                  ? !common.extensions.length
                  : limit.extensions.every((ext) => common.extensions.includes(ext))),
            ),
          ),
      );
}

export function projectAccess(
  files: AppProjectFiles,
  prior: ProjectDecisions = empty,
  ceiling: readonly string[] = ["."],
  limits?: Limits,
) {
  const approved = limits && approvedLimits(limits, prior);
  const expanded = additionalLimits(limits ?? [], prior.policy?.reviewed);
  const expandedDirectories = expanded.map((limit) => limit.directory);
  // Permissions are constant between two directory boundaries. Evaluate all
  // boundaries in parent-first order, retaining only changes from the nearest ancestor.
  const points = [
    ...new Set([
      ...files.read,
      ...(files.write ?? []),
      ...ceiling,
      ...(approved ?? []).map((limit) => limit.directory),
      ...prior.reads,
      ...prior.deniedReads,
      ...prior.writes,
      ...prior.deniedWrites,
    ]),
  ].sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0));
  function rules(accept: (directory: string) => boolean) {
    const result: ProjectDirectoryRule[] = [];
    for (const directory of points) {
      const inherited = result.findLast((rule) => appDirectoryContains(rule.directory, directory));
      const included = accept(directory);
      if (included !== (inherited?.effect === "include"))
        result.push({ directory, effect: included ? "include" : "exclude" });
    }
    return result;
  }
  const read = (path: string) => decision(prior.reads, prior.deniedReads, path);
  const write = (path: string) => decision(prior.writes, prior.deniedWrites, path);
  const requested = (path: string) =>
    !prior.viewOnly &&
    covers(files.write ?? [], path) &&
    covers(ceiling, path) &&
    covers(files.read, path);
  const directoryRequests = rules(
    (path) => requested(path) && read(path) !== false && write(path) === undefined,
  );
  return {
    limits,
    directoryRequests,
    expanded,
    read: {
      effective: rules((path) => covers(files.read, path) && read(path) === true),
      pending: rules((path) => covers(files.read, path) && read(path) === undefined),
    },
    write: {
      effective: rules(
        (path) =>
          requested(path) &&
          read(path) === true &&
          write(path) === true &&
          (!approved || approved.some((l) => appDirectoryContains(l.directory, path))),
      ),
      pending: !expanded.length
        ? directoryRequests
        : rules(
            (path) =>
              requested(path) &&
              read(path) !== false &&
              (write(path) === undefined ||
                (write(path) && covers(expandedDirectories, path)) === true),
          ),
    },
  };
}

export function recordDecision(
  previous: ProjectDecisions | undefined,
  shown: ReturnType<typeof projectAccess>,
  answer: "allow" | "view" | "decline",
): ProjectDecisions {
  const prior = previous ?? empty;
  const keep = answer === "decline";
  const viewOnly = prior.viewOnly || answer === "view";
  const merge = (values: readonly string[], rules: readonly ProjectDirectoryRule[]) => [
    ...new Set([
      ...values,
      ...rules.filter((rule) => rule.effect === "include").map((rule) => rule.directory),
    ]),
  ];
  const reads = keep ? prior.reads : merge(prior.reads, shown.read.pending);
  const deniedReads = keep ? merge(prior.deniedReads, shown.read.pending) : prior.deniedReads;
  // While writes are paused, a read decision must not change any saved write
  // decisions or mark a higher operation ceiling as reviewed.
  if (viewOnly && previous) return { ...prior, viewOnly, reads, deniedReads };
  const limits = shown.limits;
  const policy = limits && {
    reviewed: limits,
    approved: keep
      ? (prior.policy?.approved ?? [])
      : !prior.policy
        ? limits
        : [
            ...approvedLimits(
              limits.filter((limit) => !shown.expanded.includes(limit)),
              prior,
            ),
            ...shown.expanded,
          ],
  };
  return {
    ...(policy ? { policy } : {}),
    viewOnly,
    reads,
    deniedReads,
    writes: viewOnly || keep ? prior.writes : merge(prior.writes, shown.write.pending),
    deniedWrites: keep ? merge(prior.deniedWrites, shown.directoryRequests) : prior.deniedWrites,
  };
}
