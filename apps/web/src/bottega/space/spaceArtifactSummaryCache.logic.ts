/**
 * [INPUT]: Environment IDs and minimal Open Artifact metadata recorded on navigation or open/update RPCs.
 * [OUTPUT]: Bounded in-memory cache for synchronous Frame 0 title, type, and pin seeding in SpaceArtifactPage.
 * [POS]: Decouples SpaceArtifactPage's instant loading header from Space catalog hook imports.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  OpenArtifactId,
  OpenArtifactSummary,
  OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";

interface SpaceArtifactSeed {
  readonly id: typeof OpenArtifactId.Type;
  readonly title: string;
  readonly type: OpenArtifactTypeId;
  readonly pinned: boolean;
}

const MAX_CACHED_ARTIFACT_SEEDS = 500;
const cachedOpenArtifactSeeds = new Map<string, SpaceArtifactSeed>();

function artifactSeedCacheKey(
  environmentId: EnvironmentId,
  artifactId: typeof OpenArtifactId.Type,
): string {
  return `${environmentId}:${artifactId}`;
}

export function rememberOpenArtifactSeed(
  environmentId: EnvironmentId,
  seed: SpaceArtifactSeed,
): void {
  const key = artifactSeedCacheKey(environmentId, seed.id);
  const next: SpaceArtifactSeed = {
    id: seed.id,
    title: seed.title,
    type: seed.type,
    pinned: seed.pinned,
  };
  cachedOpenArtifactSeeds.delete(key);
  cachedOpenArtifactSeeds.set(key, next);
  while (cachedOpenArtifactSeeds.size > MAX_CACHED_ARTIFACT_SEEDS) {
    const oldest = cachedOpenArtifactSeeds.keys().next().value;
    if (oldest === undefined) break;
    cachedOpenArtifactSeeds.delete(oldest);
  }
}

export function rememberOpenArtifactSummary(
  environmentId: EnvironmentId,
  summary: Pick<OpenArtifactSummary, "id" | "title" | "type" | "pinned">,
): void {
  rememberOpenArtifactSeed(environmentId, {
    id: summary.id,
    title: summary.title,
    type: summary.type,
    pinned: summary.pinned,
  });
}

export function getCachedOpenArtifactSeed(
  environmentId: EnvironmentId | null,
  artifactId: typeof OpenArtifactId.Type,
): SpaceArtifactSeed | null {
  if (!environmentId) return null;
  return cachedOpenArtifactSeeds.get(artifactSeedCacheKey(environmentId, artifactId)) ?? null;
}

export function clearCachedOpenArtifactSeeds(): void {
  cachedOpenArtifactSeeds.clear();
}
