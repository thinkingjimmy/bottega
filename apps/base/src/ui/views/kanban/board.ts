/**
 * [INPUT]: Typed SQLite lanes, selectable options, record writes, and the active board.
 * [OUTPUT]: Board actions, stable lane identifiers, card-field selection, and shared colors for lanes and chips.
 * [POS]: The contract between KanbanView, its lanes, and its cards.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { BaseColumn, BaseRow, SqlCell, SqlField } from "../../../core/model/base-values";
import type { Lane } from "../../../data/queries";
import type { ViewProps } from "../common";

export type OptionPatch = { label: string } | { color: string | null };
export type Board = ViewProps<"kanban"> & {
  move: (row: BaseRow, column: string, destination: SqlCell) => Promise<void>;
  addCard: (seed: SqlField) => void;
  updateOption: (column: string, option: string, change: OptionPatch) => Promise<void>;
  addGroupColumn: () => void;
  configure: (() => void) | undefined;
};
export type Item = { row: BaseRow; group: string };
export type RequestMove = (item: Item, trigger: HTMLButtonElement) => void;
export const laneKey = ({ storage, value }: SqlCell) => JSON.stringify([storage, value]);
export const labelFor = (lane: Lane, unassigned: string) =>
  lane.option?.label ?? String(lane.value ?? unassigned);

export const tones = [
  "blue",
  "amber",
  "green",
  "violet",
  "red",
  "teal",
  "orange",
  "pink",
  "gray",
] as const;
export type Tone = (typeof tones)[number];
const aliases: ReadonlyMap<string, Tone> = new Map([
  ["sky", "blue"],
  ["yellow", "amber"],
  ["emerald", "green"],
  ["purple", "violet"],
  ["rose", "red"],
  ["cyan", "teal"],
  ["grey", "gray"],
  ["slate", "gray"],
  ["neutral", "gray"],
]);
export function normalizeTone(color: string | undefined): Tone | undefined {
  const declared = color?.trim().toLowerCase() ?? "";
  if (!declared) return undefined;
  return tones.find((tone) => tone === declared) ?? aliases.get(declared);
}

export function optionTone(column: BaseColumn, value: string | undefined): Tone {
  const index = column.options.findIndex((option) => option.value === value);
  if (index < 0) return "gray";
  return normalizeTone(column.options[index]?.color) ?? tones[index % (tones.length - 1)]!;
}

export function cardFields(
  columns: BaseColumn[],
  titleId: string,
  groupId: string,
  chosen?: string[],
) {
  const visible = columns.filter((col) => !col.hidden);
  const title = visible.find((col) => col.id === titleId);
  const byId = new Map(visible.map((col) => [col.id, col]));
  const selected = chosen?.length
    ? chosen.flatMap((id) => byId.get(id) ?? [])
    : visible.filter((col) => !col.rowIdAlias);
  const extra = selected.filter((col) => col.id !== titleId && col.id !== groupId);
  const cover = extra.find((col) => col.type === "attachment");
  return { title, cover, extra, limit: chosen?.length ? extra.length : 4 };
}

export function cardVisibility(
  columns: BaseColumn[],
  config: Board["view"]["config"],
  change: (fields: string[]) => void,
) {
  const { cardTitle, groupBy } = config;
  const selected = new Set(
    cardFields(columns, cardTitle, groupBy, config.cardFields).extra.map((col) => col.id),
  );
  const canToggle = (col: BaseColumn) => !col.hidden && col.id !== cardTitle && col.id !== groupBy;
  const hidden = new Set(
    columns.filter((col) => canToggle(col) && !selected.has(col.id)).map((col) => col.id),
  );
  return {
    canToggle,
    has: (id: string) => hidden.has(id),
    toggle: (id: string) => {
      const next = selected.has(id) ? [...selected].filter((col) => col !== id) : [...selected, id];
      change(next.length ? next : [cardTitle]);
    },
  };
}
