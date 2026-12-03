/**
 * [INPUT]: A CSV file selection and the available destination table.
 * [OUTPUT]: A Base CSV import form.
 * [POS]: Validates the form before the data adapter imports it in one transaction.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { Input } from "../../../components/controls/input";
import { tableHasPrimaryKey, type BaseTable } from "../../../data/catalog";
import { importCsv } from "../../../data/schema/csv";
import { tableNameValid } from "../../../data/schema/structure";
import { useBaseText } from "../../i18n/translate";
import { FormDialog } from "../FormDialog";

export function CsvDialog({
  table,
  close,
  imported,
}: {
  table?: BaseTable | undefined;
  close: () => void;
  imported: (table: string) => Promise<void>;
}) {
  const t = useBaseText();
  const [file, setFile] = useState<File>();
  const [existing, setExisting] = useState(false);
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState("");
  const writableTable = table && tableHasPrimaryKey(table) ? table : undefined;
  const intoCurrent = writableTable && existing;
  return (
    <FormDialog
      title={t("importCsv")}
      description={t("importCsvHelp")}
      submitLabel={t("importCsv")}
      canSave={!!file && (intoCurrent || (tableNameValid(name) && !!purpose.trim()))}
      onClose={close}
      onSave={async () => {
        if (!file) return;
        const target = intoCurrent
          ? writableTable
          : { name: name.trim(), description: purpose.trim() };
        await importCsv(file, target);
        await imported(target.name);
      }}
    >
      <label>
        {t("csvFile")}
        <Input
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => setFile(event.target.files?.[0])}
        />
      </label>
      {writableTable ? (
        <label>
          {t("importDestination")}
          <select
            value={existing ? "current" : "new"}
            onChange={(event) => setExisting(event.target.value === "current")}
          >
            <option value="new">{t("newTable")}</option>
            <option value="current">{writableTable.name}</option>
          </select>
        </label>
      ) : null}
      {intoCurrent ? null : (
        <>
          <label>
            {t("tableName")}
            <Input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label>
            {t("tablePurpose")}
            <Input value={purpose} onChange={(event) => setPurpose(event.target.value)} required />
          </label>
        </>
      )}
    </FormDialog>
  );
}
