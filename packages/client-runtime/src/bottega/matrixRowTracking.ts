/**
 * [INPUT]: Matrix rows with environment/instance cells and a MatrixPage tracking the open row.
 * [OUTPUT]: followTrackedMatrixRow — Bottega's identity-preserving matrix row follower for duplicate renames and staggered multi-environment updates.
 * [POS]: Bottega client-runtime helper delegated to by inherited environmentMatrix.ts so upstream matrix tracking stays minimal.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MatrixEnvironment, MatrixPage, MatrixRow } from "../environmentMatrix.ts";

type TrackedMatrixRow = MatrixRow & {
  readonly cells: ReadonlyArray<{
    readonly environment: MatrixEnvironment;
    readonly id: string;
  }>;
};

const placeOf = ({ environment, id }: TrackedMatrixRow["cells"][number]) =>
  `${environment.environmentId}:${id}`;

/**
 * Follows an open matrix row without jumping to sibling duplicates during renames or staggered
 * multi-environment updates. Once initial cell identities are known, prefers clean (foreign-free)
 * rows over transiently mixed rows and strips foreign sibling cells/state from any mixed match.
 */
export function followTrackedMatrixRow<Row extends TrackedMatrixRow>(
  rows: ReadonlyArray<Row>,
  page: MatrixPage,
): { readonly row: Row | undefined; readonly page: MatrixPage } {
  const rememberedList =
    page.places !== undefined && page.places.length > 0
      ? page.places
      : page.place !== ""
        ? [page.place]
        : [];
  let row: Row | undefined;
  if (rememberedList.length > 0) {
    const remembered = new Set(rememberedList);
    let bestClean = false;
    let bestMatched = 0;
    let bestForeign = Number.POSITIVE_INFINITY;
    for (const candidate of rows) {
      let matched = 0;
      for (const cell of candidate.cells) {
        if (remembered.has(placeOf(cell))) matched += 1;
      }
      if (matched === 0) continue;
      const foreign = candidate.cells.length - matched;
      const clean = foreign === 0;
      if (
        (clean && !bestClean) ||
        (clean === bestClean &&
          (matched > bestMatched || (matched === bestMatched && foreign < bestForeign)))
      ) {
        row = candidate;
        bestClean = clean;
        bestMatched = matched;
        bestForeign = foreign;
      }
    }
    if (row !== undefined && !bestClean) {
      const keptCells = row.cells.filter((cell) => remembered.has(placeOf(cell)));
      const droppedEnvs = new Set(
        row.cells
          .filter((cell) => !remembered.has(placeOf(cell)))
          .map(({ environment }) => environment.environmentId),
      );
      row = {
        ...row,
        cells: keptCells,
        added: new Set(keptCells.map(({ environment }) => environment.environmentId)),
        states: new Map(
          [...row.states].filter(([environmentId]) => !droppedEnvs.has(environmentId)),
        ),
      };
    }
  } else {
    row = rows.find(({ key }) => key === page.key);
  }
  if (row === undefined) return { row, page };
  const nextPlaces = rememberedList.length > 0 ? rememberedList : row.cells.map(placeOf);
  const nextPlace = page.place !== "" ? page.place : (nextPlaces[0] ?? "");
  const next: MatrixPage = { key: row.key, place: nextPlace, places: nextPlaces, name: row.name };
  return {
    row,
    page:
      next.key === page.key &&
      next.place === page.place &&
      next.places === page.places &&
      next.name === page.name
        ? page
        : next,
  };
}
