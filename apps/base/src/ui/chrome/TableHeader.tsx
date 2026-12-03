/**
 * [INPUT]: The active table, the table switcher, write permissions, and the table-level actions.
 * [OUTPUT]: TableHeader: the switcher, the table actions menu, and the purpose line that expands on click.
 * [POS]: The top of every Base view. Table actions live here; view actions live in ViewToolbar and column actions in ColumnMenu.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState, type ReactNode } from "react";
import { Download, Ellipsis, Pencil, Sigma, Trash2, Upload } from "lucide-react";
import { Button } from "../../components/controls/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/overlays/dropdown-menu";
import type { BaseTable } from "../../data/catalog";
import type { StructureAction } from "../../data/schema/structure";
import { useBaseText } from "../i18n/translate";

export function TableHeader({
  switcher,
  table,
  canWrite,
  writable,
  exporting,
  exportCsv,
  importCsv,
  showStats,
  changeStructure,
}: {
  switcher: ReactNode;
  table: BaseTable;
  canWrite: boolean;
  writable: boolean;
  exporting: boolean;
  exportCsv: () => void;
  importCsv: () => void;
  showStats: () => void;
  changeStructure: (action: StructureAction) => void;
}) {
  const t = useBaseText();
  const [expanded, setExpanded] = useState(false);
  return (
    <header className="table-header">
      <h1 className="sr-only">{table.name}</h1>
      <div className="table-header-row">
        {switcher}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label={t("tableActions")}>
              <Ellipsis size={16} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-auto min-w-48">
            {canWrite ? (
              <DropdownMenuItem
                disabled={!writable}
                onSelect={() => changeStructure("renameTable")}
              >
                <Pencil size={14} />
                {t("renameTable")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={showStats}>
              <Sigma size={14} />
              {t("columnStats")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {canWrite ? (
              <DropdownMenuItem onSelect={importCsv}>
                <Upload size={14} />
                {t("importCsv")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem disabled={exporting} onSelect={exportCsv}>
              <Download size={14} />
              {t("exportCsv")}
            </DropdownMenuItem>
            {canWrite ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  disabled={!writable}
                  onSelect={() => changeStructure("deleteTable")}
                >
                  <Trash2 size={14} />
                  {t("deleteTable")}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {table.description ? (
        <button
          type="button"
          className="table-description"
          data-expanded={expanded || undefined}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {table.description}
        </button>
      ) : null}
    </header>
  );
}
