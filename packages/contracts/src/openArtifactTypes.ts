/**
 * [INPUT]: Type identifiers for the bundled Open Artifact editors.
 * [OUTPUT]: The ordered type catalog and a guard for its identifiers.
 * [POS]: Shared by wire schemas and the standalone CLI bootstrap.
 * [PROTOCOL]: Update this header when making changes.
 */

export const OPEN_ARTIFACT_TYPE_IDS = [
  "design",
  "slides",
  "docs",
  "whiteboard",
  "sheets",
  "data",
  "design-system",
  "motion",
] as const;

export type OpenArtifactTypeId = (typeof OPEN_ARTIFACT_TYPE_IDS)[number];

export function isOpenArtifactTypeId(value: unknown): value is OpenArtifactTypeId {
  return OPEN_ARTIFACT_TYPE_IDS.some((type) => type === value);
}
