/**
 * [INPUT]: Storage file path inside config.baseDir/open-artifact, OpenArtifactId, BottegaDesignOptions, and owning ThreadId.
 * [OUTPUT]: Durable, bounded PendingDesignOptionsStore persisted across server restarts via atomic JSON writes.
 * [POS]: Backs Adapter and ThreadArtifacts so Space New Design options survive restarts until consumed or invalidated by thread handoff.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Persists bounded Space Design defaults next to the Open Artifact daemon home.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { BottegaDesignOptions, OpenArtifactId } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

class PendingDesignOptionsStoreError extends Schema.TaggedError<PendingDesignOptionsStoreError>()(
  "PendingDesignOptionsStoreError",
  { cause: Schema.Defect() },
) {}

const MAX_PENDING_DESIGN_ENTRIES = 500;

const PendingDesignArtifactTypeSchema = Schema.Literals(["design", "slides"]);
type PendingDesignArtifactType = typeof PendingDesignArtifactTypeSchema.Type;

const PendingDesignEntrySchema = Schema.Struct({
  id: OpenArtifactId,
  options: BottegaDesignOptions,
  threadId: Schema.NullOr(ThreadId),
  artifactType: Schema.optionalKey(PendingDesignArtifactTypeSchema),
});
type PendingDesignEntry = typeof PendingDesignEntrySchema.Type;

const PendingDesignStoreFileSchema = Schema.Struct({
  version: Schema.Literal(1),
  entries: Schema.Array(PendingDesignEntrySchema),
});

const decodePendingDesignFile = Schema.decodeUnknownOption(PendingDesignStoreFileSchema);
const encodePendingDesignFile = Schema.encodeSync(PendingDesignStoreFileSchema);

export interface PendingDesignOptionsStore {
  readonly save: (
    id: typeof OpenArtifactId.Type,
    options: BottegaDesignOptions,
    artifactType?: PendingDesignArtifactType,
  ) => Effect.Effect<void>;
  readonly bindOrInvalidate: (
    id: typeof OpenArtifactId.Type,
    threadId: ThreadId,
  ) => Effect.Effect<void>;
  readonly peekEntry: (
    id: typeof OpenArtifactId.Type,
    threadId: ThreadId,
  ) => Effect.Effect<
    | {
        readonly options: BottegaDesignOptions;
        readonly artifactType: PendingDesignArtifactType;
      }
    | undefined
  >;
  readonly consume: (id: typeof OpenArtifactId.Type) => Effect.Effect<void>;
}

async function readInitialEntries(
  filePath: string,
): Promise<Map<typeof OpenArtifactId.Type, PendingDesignEntry>> {
  const entries = new Map<typeof OpenArtifactId.Type, PendingDesignEntry>();
  let raw: string;
  try {
    raw = await NodeFSP.readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
      return entries;
    }
    throw error;
  }
  const parsed: unknown = JSON.parse(raw);
  const decoded = decodePendingDesignFile(parsed);
  if (Option.isNone(decoded)) {
    return entries;
  }
  for (const entry of decoded.value.entries.slice(-MAX_PENDING_DESIGN_ENTRIES)) {
    entries.set(entry.id, entry);
  }
  return entries;
}

async function writeEntriesAtomic(
  filePath: string,
  entries: ReadonlyMap<typeof OpenArtifactId.Type, PendingDesignEntry>,
): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  const encoded = encodePendingDesignFile({
    version: 1,
    entries: [...entries.values()],
  });
  const tempPath = `${filePath}.tmp-${NodeCrypto.randomBytes(6).toString("hex")}`;
  await NodeFSP.writeFile(tempPath, `${JSON.stringify(encoded, null, 2)}\n`, "utf8");
  await NodeFSP.rename(tempPath, filePath);
}

export const makePendingDesignOptionsStore = Effect.fn("PendingDesignOptionsStore.make")(function* (
  filePath: string,
): Effect.fn.Return<PendingDesignOptionsStore> {
  const gate = yield* Semaphore.make(1);
  const entries = yield* Effect.tryPromise({
    try: () => readInitialEntries(filePath),
    catch: (cause) => new PendingDesignOptionsStoreError({ cause }),
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning("Could not load persisted Space Design defaults; starting empty.", {
        filePath,
        cause: error.cause,
      }).pipe(Effect.as(new Map<typeof OpenArtifactId.Type, PendingDesignEntry>())),
    ),
  );

  const persist = Effect.tryPromise({
    try: () => writeEntriesAtomic(filePath, entries),
    catch: (cause) => new PendingDesignOptionsStoreError({ cause }),
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning("Could not persist Space Design defaults.", {
        filePath,
        cause: error.cause,
      }),
    ),
  );

  const save: PendingDesignOptionsStore["save"] = (id, options, artifactType) =>
    gate.withPermit(
      Effect.suspend(() => {
        if (entries.size >= MAX_PENDING_DESIGN_ENTRIES && !entries.has(id)) {
          const oldest = entries.keys().next().value;
          if (oldest !== undefined) entries.delete(oldest);
        }
        entries.set(id, {
          id,
          options,
          threadId: null,
          ...(artifactType !== undefined && artifactType !== "design" ? { artifactType } : {}),
        });
        return persist;
      }),
    );

  const bindOrInvalidate: PendingDesignOptionsStore["bindOrInvalidate"] = (id, threadId) =>
    gate.withPermit(
      Effect.suspend(() => {
        const current = entries.get(id);
        if (!current) return Effect.void;
        if (current.threadId === null) {
          entries.set(id, { ...current, threadId });
          return persist;
        }
        if (current.threadId !== threadId) {
          entries.delete(id);
          return persist;
        }
        return Effect.void;
      }),
    );

  const peekEntry: PendingDesignOptionsStore["peekEntry"] = (id, threadId) =>
    gate.withPermit(
      Effect.suspend(() => {
        const current = entries.get(id);
        if (!current) return Effect.undefined;
        if (current.threadId !== null && current.threadId !== threadId) {
          entries.delete(id);
          return persist.pipe(Effect.as(undefined));
        }
        return Effect.succeed({
          options: current.options,
          artifactType: current.artifactType ?? "design",
        });
      }),
    );

  const consume: PendingDesignOptionsStore["consume"] = (id) =>
    gate.withPermit(
      Effect.suspend(() => {
        if (!entries.delete(id)) return Effect.void;
        return persist;
      }),
    );

  return {
    save,
    bindOrInvalidate,
    peekEntry,
    consume,
  };
});
