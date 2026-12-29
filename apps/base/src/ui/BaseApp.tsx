/**
 * [INPUT]: The injected SDK context and the project database catalog.
 * [OUTPUT]: The live Base workspace with table, view, and record navigation on every host.
 * [POS]: The common entry used by all three AppFrame surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  baseTargetFromRoute,
  baseTargetRoute,
  maxBaseRouteLength,
} from "@t3tools/contracts/baseRoutes";
import { localizeTableColumns } from "../core/model/column-labels";
import { RecordTarget } from "./records/RecordTarget";
import { ChevronLeft, Table2 } from "lucide-react";
import { Button } from "../components/controls/button";
import { Spinner } from "../components/feedback/spinner";
import { TooltipProvider } from "../components/overlays/tooltip";
import { tableHasPrimaryKey } from "../data/catalog";
import { useCatalog } from "../data/live";
import { sdk } from "../data/sdk";
import { TableList, TableSwitcher } from "./chrome/TablePicker";
import { CsvDialog } from "./editors/table/CsvDialog";
import { CreateTableDialog, StructureDialog } from "./editors/table/TableDialogs";
import type { StructureAction } from "../data/schema/structure";
import { baseLocale, translations, useBaseText } from "./i18n/translate";
import { ProjectFileNoticeBanner, ProjectFileProvider } from "./fields/ProjectFileContext";
import { ReadError } from "./views/common";
import { resolveBaseAppSelection } from "./baseAppSelection.logic";
import { Workbench } from "./Workbench";

type Structure = { action: StructureAction; column?: string | undefined };

const narrowTouch = "(max-width: 640px) and (pointer: coarse)";
function subscribeToNarrowTouch(notify: () => void) {
  const media = window.matchMedia(narrowTouch);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export function BaseApp() {
  const t = useBaseText();
  const [dialog, setDialog] = useState<"create" | "import" | Structure>();
  const [target, setTarget] = useState(() => baseTargetFromRoute(sdk.context.route));
  const [canWrite, setCanWrite] = useState(sdk.context.canWrite);
  const [theme, setTheme] = useState(sdk.context.theme);
  const [pin, setPin] = useState(sdk.context.pin);
  const [bottomInset, setBottomInset] = useState(sdk.context.bottomInset);
  const [headerInsets, setHeaderInsets] = useState(sdk.context.headerInsets);
  const nativeHeader = Boolean(sdk.ui.setHeader);
  const nativeDock = Boolean(sdk.ui.setDock);
  const nativeMenu = Boolean(sdk.ui.setMenu);
  const nativeSearch = Boolean(sdk.ui.setSearch);
  const mergedCardHeader = Boolean(
    headerInsets && (headerInsets.left > 0 || headerInsets.right > 0),
  );
  const headerUnfocused = mergedCardHeader && headerInsets?.focused === false;
  const headerHoveredByHost = headerUnfocused && headerInsets?.headerHovered === true;
  const catalog = useCatalog();
  const tables = useMemo(
    () => (catalog.tables ? localizeTableColumns(catalog.tables, (key) => t(key)) : undefined),
    [catalog.tables, t],
  );
  const narrowTouchMatches = useSyncExternalStore(
    subscribeToNarrowTouch,
    () => window.matchMedia(narrowTouch).matches,
  );
  const usesTablePages = narrowTouchMatches && !mergedCardHeader;
  const { showsTableList, active, view, route } = resolveBaseAppSelection({
    target,
    tables,
    usesTablePages,
  });
  const activeName = active?.name;
  const ready = catalog.tables !== undefined;
  useEffect(() => {
    if (ready) void sdk.ui.routeChanged(route).catch(() => undefined);
  }, [ready, route]);

  useEffect(() => {
    if ((ready || catalog.error) && nativeHeader && (!activeName || !usesTablePages)) {
      void sdk.ui.setHeader?.({ narrow: usesTablePages }).catch(() => undefined);
    }
    if ((ready || catalog.error) && nativeDock && (!activeName || !usesTablePages)) {
      void sdk.ui.setDock?.({ mode: "hidden" }).catch(() => undefined);
    }
    if ((ready || catalog.error) && nativeMenu && (!activeName || !usesTablePages)) {
      void sdk.ui.setMenu?.({ mode: "hidden" }).catch(() => undefined);
    }
  }, [ready, catalog.error, nativeHeader, nativeDock, nativeMenu, activeName, usesTablePages]);

  useEffect(() => {
    const root = document.documentElement;
    if (typeof bottomInset === "number" && Number.isFinite(bottomInset) && bottomInset >= 0) {
      root.style.setProperty("--bottega-safe-bottom", `${Math.round(bottomInset)}px`);
      return () => {
        root.style.removeProperty("--bottega-safe-bottom");
      };
    }
    root.style.removeProperty("--bottega-safe-bottom");
  }, [bottomInset]);

  useEffect(() => {
    const root = document.documentElement;
    if (!mergedCardHeader || !headerInsets) {
      root.style.removeProperty("--bottega-header-inset-left");
      root.style.removeProperty("--bottega-header-inset-right");
      root.style.removeProperty("--bottega-header-height");
      return;
    }
    const left = Number.isFinite(headerInsets.left)
      ? Math.max(0, Math.round(headerInsets.left))
      : 0;
    const right = Number.isFinite(headerInsets.right)
      ? Math.max(0, Math.round(headerInsets.right))
      : 0;
    root.style.setProperty("--bottega-header-inset-left", `${left}px`);
    root.style.setProperty("--bottega-header-inset-right", `${right}px`);
    if (
      typeof headerInsets.height === "number" &&
      Number.isFinite(headerInsets.height) &&
      headerInsets.height > 0
    ) {
      root.style.setProperty("--bottega-header-height", `${Math.round(headerInsets.height)}px`);
    } else {
      root.style.removeProperty("--bottega-header-height");
    }
    return () => {
      root.style.removeProperty("--bottega-header-inset-left");
      root.style.removeProperty("--bottega-header-inset-right");
      root.style.removeProperty("--bottega-header-height");
    };
  }, [mergedCardHeader, headerInsets]);

  useEffect(() => {
    const root = document.documentElement;
    if (headerUnfocused) {
      root.setAttribute("data-header-unfocused", "true");
    } else {
      root.removeAttribute("data-header-unfocused");
    }
    if (headerHoveredByHost) {
      root.setAttribute("data-header-hovered", "true");
    } else {
      root.removeAttribute("data-header-hovered");
    }
    return () => {
      root.removeAttribute("data-header-unfocused");
      root.removeAttribute("data-header-hovered");
    };
  }, [headerUnfocused, headerHoveredByHost]);

  useEffect(() => {
    const select = sdk.on("navigate", (route) => setTarget(baseTargetFromRoute(route)));
    const updatePermission = sdk.on("permissionschange", setCanWrite);
    const updateTheme = sdk.on("themechange", setTheme);
    const updatePin = sdk.on("pinchange", setPin);
    const updateBottomInset = sdk.on("bottominsetchange", setBottomInset);
    const updateHeaderInsets = sdk.on("headerinsetschange", setHeaderInsets);
    const updateLocale = sdk.on("localechange", (locale) => {
      const language = baseLocale(locale);
      document.documentElement.lang = language;
      void translations.changeLanguage(language);
    });
    return () => {
      select();
      updatePermission();
      updateTheme();
      updatePin();
      updateBottomInset();
      updateHeaderInsets();
      updateLocale();
    };
  }, []);

  const newTable = canWrite ? () => setDialog("create") : undefined;
  const picker = active &&
    tables && {
      tables,
      active,
      select: (table: string) => setTarget({ table }),
      create: newTable,
    };
  async function changed(table?: string) {
    await catalog.refresh(true);
    setTarget(table ? { table } : {});
  }

  return (
    <TooltipProvider>
      <ProjectFileProvider>
        <main className="base" data-base-ready={ready}>
          <ProjectFileNoticeBanner />
          {catalog.error ? (
            <div className="load-status">
              <ReadError error={catalog.error} />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void catalog.refresh(true);
                }}
              >
                {t("retry")}
              </Button>
            </div>
          ) : null}
          {!tables && !catalog.error ? (
            <p className="load-status" role="status">
              <Spinner aria-hidden />
              {t("loading")}
            </p>
          ) : null}
          {tables?.length === 0 ? (
            <div className="base-empty">
              <Table2 size={28} aria-hidden />
              <p>{canWrite ? t("emptyTableChoices") : t("noTables")}</p>
              {newTable ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button type="button" onClick={newTable}>
                    {t("newTable")}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setDialog("import")}>
                    {t("importCsv")}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
          {showsTableList && tables?.length ? (
            <TableList
              tables={tables}
              select={(table) => setTarget({ table })}
              create={newTable}
              importCsv={canWrite ? () => setDialog("import") : undefined}
            />
          ) : null}
          {ready && target.record && !active ? (
            <RecordTarget
              token={target.record}
              table={undefined}
              writable={false}
              close={() => setTarget({})}
            />
          ) : null}
          {active && picker ? (
            <Workbench
              key={active.name}
              switcher={
                usesTablePages ? (
                  <button
                    type="button"
                    className="table-switch base-table-back"
                    onClick={() => setTarget({})}
                    aria-label={t("tables")}
                  >
                    <ChevronLeft size={18} aria-hidden />
                    <span className="table-switch-name">{active.name}</span>
                  </button>
                ) : (
                  <TableSwitcher {...picker} />
                )
              }
              table={active}
              compactLayout={!usesTablePages}
              mobileLayout={usesTablePages}
              mergedCardHeader={mergedCardHeader}
              nativeHeader={nativeHeader}
              nativeDock={nativeDock}
              nativeMenu={nativeMenu}
              nativeSearch={nativeSearch}
              pin={pin}
              onTogglePin={
                sdk.ui.togglePin ? () => void sdk.ui.togglePin!().catch(() => undefined) : undefined
              }
              onOpenInNewWindow={
                sdk.ui.openInNewWindow
                  ? () => void sdk.ui.openInNewWindow!().catch(() => undefined)
                  : undefined
              }
              onCloseCard={
                mergedCardHeader && sdk.ui.closeCard
                  ? () => void sdk.ui.closeCard!().catch(() => undefined)
                  : undefined
              }
              headerUnfocused={headerUnfocused}
              headerHoveredByHost={headerHoveredByHost}
              onHeaderHover={
                mergedCardHeader && sdk.ui.setHeaderHover
                  ? (hovered) => void sdk.ui.setHeaderHover!(hovered).catch(() => undefined)
                  : undefined
              }
              onBackToTables={() => setTarget({})}
              revision={catalog.revision}
              refresh={catalog.refresh}
              theme={theme}
              canWrite={canWrite}
              targetView={view}
              targetRecord={target.record}
              selectRecord={(record) => {
                const next = {
                  table: active.name,
                  ...(view ? { view } : {}),
                  ...(record ? { record } : {}),
                };
                if (record && baseTargetRoute(next).length > maxBaseRouteLength) return false;
                setTarget(next);
                return true;
              }}
              changeStructure={(action, column) => setDialog({ action, column })}
              importCsv={() => setDialog("import")}
              choose={(view) => setTarget({ table: active.name, view })}
            />
          ) : null}
          {canWrite && dialog === "create" ? (
            <CreateTableDialog close={() => setDialog(undefined)} created={changed} />
          ) : null}
          {canWrite && dialog === "import" ? (
            <CsvDialog table={active} close={() => setDialog(undefined)} imported={changed} />
          ) : null}
          {canWrite &&
          active &&
          tableHasPrimaryKey(active) &&
          dialog &&
          dialog !== "create" &&
          dialog !== "import" ? (
            <StructureDialog
              key={`${active.name}:${dialog.action}:${dialog.column ?? ""}`}
              action={dialog.action}
              column={dialog.column}
              table={active}
              close={() => setDialog(undefined)}
              changed={changed}
            />
          ) : null}
        </main>
      </ProjectFileProvider>
    </TooltipProvider>
  );
}
