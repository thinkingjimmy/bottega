/**
 * [INPUT]: Base's writable catalog, table schema actions, and migration warnings.
 * [OUTPUT]: Forms for creating, renaming, and deleting tables and columns.
 * [POS]: Base's table and column confirmation UI at all supported widths. A column action opened from a column menu starts on that column.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useState } from "react";
import { Input } from "../../../components/controls/input";
import type { BaseTable } from "../../../data/catalog";
import {
  changeStructure,
  createTable,
  tableNameValid,
  type StructureAction,
} from "../../../data/schema/structure";
import { sdk } from "../../../data/sdk";
import { useBaseText } from "../../i18n/translate";
import { FormDialog } from "../FormDialog";

export function CreateTableDialog({
  close,
  created,
}: {
  close: () => void;
  created: (table: string) => Promise<void>;
}) {
  const t = useBaseText();
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState("");
  return (
    <FormDialog
      title={t("newTable")}
      onClose={close}
      canSave={tableNameValid(name) && !!purpose.trim()}
      onSave={async () => {
        await createTable(name.trim(), purpose.trim());
        await created(name.trim());
      }}
    >
      <label>
        {t("tableName")}
        <Input value={name} onChange={(event) => setName(event.target.value)} required autoFocus />
      </label>
      <label>
        {t("tablePurpose")}
        <Input value={purpose} onChange={(event) => setPurpose(event.target.value)} required />
      </label>
    </FormDialog>
  );
}

function Impact({
  table,
  column,
  receive,
}: {
  table: string;
  column?: string;
  receive: (ready: boolean) => void;
}) {
  const t = useBaseText();
  const [warnings, setWarnings] = useState<string[] | null>();
  useEffect(() => {
    let current = true;
    void sdk.db.migrationWarnings({ table, ...(column ? { column } : {}) }).then(
      (result) => {
        if (!current) return;
        setWarnings(result);
        receive(true);
      },
      () => {
        if (!current) return;
        setWarnings(null);
        receive(true);
      },
    );
    return () => {
      current = false;
    };
  }, [table, column, receive]);
  if (warnings === undefined) return <p role="status">{t("checkingApps")}</p>;
  if (warnings === null) return <p role="status">{t("impactUnavailable")}</p>;
  if (!warnings.length) return <p>{t("noAffectedApps")}</p>;
  return (
    <div>
      <p>{t("affectedApps")}</p>
      <ul className="list-disc ps-5">
        {warnings.map((app) => (
          <li key={app}>{app}</li>
        ))}
      </ul>
    </div>
  );
}

export function StructureDialog({
  action,
  table,
  column,
  close,
  changed,
}: {
  action: StructureAction;
  table: BaseTable;
  column?: string | undefined;
  close: () => void;
  changed: (next?: string) => Promise<void>;
}) {
  const t = useBaseText();
  const rename = action === "renameTable" || action === "renameColumn";
  const forColumn = action === "renameColumn" || action === "deleteColumn";
  const columns = table.columns.filter((field) => rename || !field.primaryKey);
  const initial = columns.find(({ id }) => id === column) ?? columns[0];
  const [selected, setSelected] = useState(initial?.id ?? "");
  const [name, setName] = useState(forColumn ? (initial?.id ?? "") : table.name);
  const [ready, setReady] = useState(false);
  const selectedColumn = forColumn ? columns.find(({ id }) => id === selected) : undefined;
  const target = forColumn ? selected : table.name;
  const validName = forColumn ? Boolean(name.trim()) && !name.includes("\0") : tableNameValid(name);
  return (
    <FormDialog
      title={t(action)}
      description={t(rename ? "renameConsequence" : "deleteConsequence")}
      onClose={close}
      canSave={ready && !!target && (!rename || (validName && name.trim() !== target))}
      submitLabel={t(rename ? "save" : "deleteAction")}
      onSave={async () => {
        await changeStructure(action, table.name, selected, name.trim());
        await changed(
          action === "renameTable"
            ? name.trim()
            : action === "deleteTable"
              ? undefined
              : table.name,
        );
      }}
    >
      {forColumn ? (
        <label>
          {t("columnName")}
          <select
            value={selected}
            onChange={(event) => {
              const next = event.target.value;
              if (next === selected) return;
              setSelected(next);
              setName(next);
              setReady(false);
            }}
          >
            {columns.map(({ id, name }) => (
              <option key={id} value={id}>
                {name === id ? id : `${name} (${id})`}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {rename ? (
        <label>
          {t("newName")}
          <Input value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
      ) : (
        <p>
          <strong>
            {selectedColumn && selectedColumn.name !== selectedColumn.id
              ? `${selectedColumn.name} (${selectedColumn.id})`
              : target}
          </strong>
        </p>
      )}
      {target ? (
        <Impact
          key={target}
          table={table.name}
          {...(forColumn ? { column: selected } : {})}
          receive={setReady}
        />
      ) : null}
      <p>{t("migrationBackup")}</p>
    </FormDialog>
  );
}
