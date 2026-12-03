/**
 * [INPUT]: Project tables with group labels, purpose descriptions, and row counts.
 * [OUTPUT]: TableSwitcher and TableList, two entry points to the same grouped table catalog.
 * [POS]: Table navigation for the view header and the narrow touch layout.
 * [PROTOCOL]: Update this header when making changes.
 */

import "./mobileTables.css";
import { useState } from "react";
import { ChevronDown, ChevronRight, Plus, Table2 } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "../../components/controls/command";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/overlays/popover";
import type { BaseTable } from "../../data/catalog";
import { Button } from "../../components/controls/button";
import { useBaseText } from "../i18n/translate";

function groupTables(tables: BaseTable[]) {
  const groups = new Map<string, BaseTable[]>();
  for (const table of tables) {
    const label = table.groupLabel ?? "";
    const group = groups.get(label);
    if (group) group.push(table);
    else groups.set(label, [table]);
  }
  return [...groups];
}

export function TableSwitcher({
  tables,
  active,
  select,
  create,
}: {
  tables: BaseTable[];
  active: BaseTable;
  select: (name: string) => void;
  create?: (() => void) | undefined;
}) {
  const t = useBaseText();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="table-switch" aria-label={t("tables")}>
          {active.groupLabel ? (
            <>
              <span className="table-switch-group">{active.groupLabel}</span>
              <span className="table-switch-sep" aria-hidden>
                /
              </span>
            </>
          ) : null}
          <span className="table-switch-name">{active.name}</span>
          <ChevronDown size={14} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="table-switcher">
        <Command>
          <CommandInput aria-label={t("findTable")} placeholder={t("findTable")} />
          <CommandList>
            <CommandEmpty>{t("noTableMatch")}</CommandEmpty>
            {groupTables(tables).map(([label, tables]) => (
              <CommandGroup key={label} heading={label || undefined}>
                {tables.map((table) => (
                  <CommandItem
                    key={table.name}
                    value={table.name}
                    data-checked={table.name === active.name}
                    className="table-option"
                    onSelect={() => {
                      select(table.name);
                      setOpen(false);
                    }}
                  >
                    <Table2 aria-hidden />
                    <span className="table-option-copy">
                      <span>{table.name}</span>
                      {table.description ? <small>{table.description}</small> : null}
                    </span>
                    <CommandShortcut className="tabular-nums tracking-normal">
                      {table.rowCount}
                    </CommandShortcut>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            {create ? (
              <>
                <CommandSeparator alwaysRender />
                <CommandGroup forceMount>
                  <CommandItem
                    forceMount
                    value={t("newTable")}
                    onSelect={() => {
                      setOpen(false);
                      create();
                    }}
                  >
                    <Plus aria-hidden />
                    {t("newTable")}
                  </CommandItem>
                </CommandGroup>
              </>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function TableList({
  tables,
  select,
  create,
  importCsv,
}: {
  tables: BaseTable[];
  select: (name: string) => void;
  create?: (() => void) | undefined;
  importCsv?: (() => void) | undefined;
}) {
  const t = useBaseText();
  const [query, setQuery] = useState("");
  const filter = query.trim().toLocaleLowerCase();
  const groups = groupTables(
    tables.filter((table) =>
      [table.name, table.description, table.groupLabel].some((value) =>
        value?.toLocaleLowerCase().includes(filter),
      ),
    ),
  );
  return (
    <section className="base-table-list" aria-label={t("tables")}>
      <div className="base-table-list-header">
        <h1>{t("tables")}</h1>
        <div className="flex flex-wrap gap-2">
          {importCsv ? (
            <Button variant="outline" onClick={importCsv}>
              {t("importCsv")}
            </Button>
          ) : null}
          {create ? <Button onClick={create}>{t("newTable")}</Button> : null}
        </div>
      </div>
      <input
        type="search"
        value={query}
        placeholder={t("findTable")}
        aria-label={t("findTable")}
        onChange={(event) => setQuery(event.target.value)}
      />
      {groups.length === 0 ? <p className="text-muted-foreground">{t("noTableMatch")}</p> : null}
      {groups.map(([label, tables]) => (
        <section key={label} className="base-table-group">
          {label ? <h2>{label}</h2> : null}
          {tables.map((table) => (
            <button
              key={table.name}
              type="button"
              className="table-option"
              onClick={() => select(table.name)}
            >
              <Table2 size={18} aria-hidden />
              <span className="table-option-copy">
                <span>{table.name}</span>
                {table.description ? <small>{table.description}</small> : null}
              </span>
              <span className="text-muted-foreground tabular-nums">{table.rowCount}</span>
              <ChevronRight size={16} aria-hidden />
            </button>
          ))}
        </section>
      ))}
    </section>
  );
}
