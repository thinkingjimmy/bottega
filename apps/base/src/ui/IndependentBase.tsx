/**
 * [INPUT]: A single visible table, personal view configurations and host-authorized pages.
 * [OUTPUT]: Full-source filtering, stable multi-selection and live charts in the built-in Base.
 * [POS]: Read-only App surface shared by a sandboxed frame and native WebView.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  BaseFrameInit,
  BasePage,
  BasePageCursor,
  BaseQuery,
  BaseRecordKey,
  PersonalBaseView,
} from "@t3tools/contracts/bottega";
import { viewDate } from "./independentView";
import { Fragment, useEffect, useRef, useState } from "react";
import type { Root } from "react-dom/client";
import { ArrowDown, ArrowUp, SlidersHorizontal } from "lucide-react";
import { Input } from "../components/controls/input";
import { Button } from "../components/controls/button";
import { clampColumnWidth } from "../core/model/views";
import { createBaseDataSource, type BaseDataSource } from "../data/BaseDataSource";
import { baseLocale, BaseLocaleProvider, initBaseLocale, useBaseText } from "./i18n/translate";
import { ChartGraphic } from "./views/ChartView";

export function IndependentBase({ init, data }: { init: BaseFrameInit; data: BaseDataSource }) {
  const t = useBaseText();
  const { table } = init;
  const fields = table.events
    ? table.fields.toSorted((a, b) => {
        const order = ["author_name", "body", "last_seen_at", "url", "handle", "view_count"];
        const index = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length);
        return index(a.name) - index(b.name);
      })
    : table.fields;
  const xLabels: Record<string, string> = table.events
    ? {
        author_name: t("baseAuthor"),
        last_seen_at: t("lastViewed"),
        body: t("basePost"),
        url: t("baseOriginal"),
        view_count: t("viewCount"),
      }
    : {};
  const initial: PersonalBaseView = {
    version: 1,
    id: "",
    name: "",
    columns: Object.fromEntries(fields.map((f) => [f.name, f.id])),
    query: init.query ?? {},
    chart: init.query?.aggregate ? "bar" : "table",
    widths: {},
  };
  const [views, setViews] = useState(init.views);
  const [view, setView] = useState(initial);
  const [panel, setPanel] = useState(false);
  const [selected, setSelected] = useState<BaseRecordKey[]>([]);
  const [history, setHistory] = useState<BasePageCursor[]>([]);
  const [result, setResult] = useState<{ key: string; version: number; page: BasePage }>();
  const snapshot = useRef<string | undefined>(undefined);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const { query, chart } = view;
  const incompatible = Object.entries(view.columns).some(
    ([name, id]) => !fields.some((f) => f.name === name && f.id === id),
  );
  const cursor = history.at(-1);
  const key = JSON.stringify([query, cursor]);
  const page = !incompatible && result?.key === key ? result.page : undefined;
  const update = (next: PersonalBaseView) => {
    setView(next);
    setHistory([]);
    setSelected([]);
    setError(false);
  };
  const change = (next: BaseQuery) => update({ ...view, query: next });
  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    const unsubscribe = data.subscribe(refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisible);
    // oxlint-disable-next-line effecttsgo/global-timers -- The Base sandbox has native browser APIs and no Effect runtime.
    const timer = setInterval(onVisible, 60_000);
    return () => {
      unsubscribe();
      clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [data]);
  useEffect(() => {
    if (incompatible) return;
    let current = true;
    // oxlint-disable-next-line effecttsgo/global-timers -- The Base sandbox has native browser APIs and no Effect runtime.
    const timeout = setTimeout(
      () => {
        void data.page(query, cursor).then(
          (p) => {
            if (!current) return;
            if (snapshot.current !== p.snapshot) {
              // Across snapshots, keep only selections whose revisions we can still verify.
              setSelected((prior) =>
                prior.filter((r) =>
                  p.keys.some((k) => k?.key === r.key && k.revision === r.revision),
                ),
              );
              snapshot.current = p.snapshot;
            }
            setResult({ page: p, key, version });
            setError(false);
          },
          (reason: unknown) => {
            if (!current) return;
            setResult(undefined);
            setSelected([]);
            if (cursor && reason instanceof Error && reason.cause === "cursor_invalid") {
              setHistory([]);
              setError(false);
            } else setError(true);
          },
        );
      },
      query.search ? 160 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timeout);
    };
  }, [key, data, incompatible, query, cursor, version]);
  const perform = async (action: () => Promise<void>) => {
    setSaving(true);
    try {
      await action();
      setError(false);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };
  const persist = (overwrite: boolean) =>
    perform(async () => {
      const saved = {
        ...view,
        // oxlint-disable-next-line effecttsgo/crypto-random-uuid -- The Base sandbox has native browser APIs and no Effect runtime.
        id: overwrite ? view.id : crypto.randomUUID(),
        name: view.name.trim(),
      };
      const list = await data.save(saved);
      setViews(list);
      setView(saved);
      setPanel(false);
    });
  const setChart = (kind: PersonalBaseView["chart"]) => {
    const { aggregate, sort: _sort, distinct: _distinct, ...rest } = query;
    const group =
      aggregate?.group ??
      (table.events
        ? kind === "line"
          ? "@viewed"
          : "handle"
        : (fields.find((f) => !f.key)?.name ?? fields[0]!.name));
    const q: BaseQuery =
      kind === "table"
        ? { ...rest, ...(view.group ? { sort: [{ field: view.group, desc: false }] } : {}) }
        : {
            ...rest,
            ...(group === "@viewed" && (!rest.date || rest.date === "all")
              ? { date: "last7" }
              : {}),
            aggregate: aggregate ?? { group, fn: "count" },
          };
    update({ ...view, chart: kind, query: q });
  };
  const sort = query.sort?.find((s) => s.field !== view.group);
  const sortBy = (field: string) => {
    const primary = { field, desc: sort?.field === field && !sort.desc };
    change({
      ...query,
      sort:
        view.group && field !== view.group
          ? [{ field: view.group, desc: false }, primary]
          : [primary],
    });
  };
  const filter = query.filters?.[0];
  const aggregate = query.aggregate;
  const date = viewDate(query.date);
  const label = (name: string) =>
    xLabels[name] ?? fields.find((f) => f.name === name)?.label ?? name;
  const options = fields.map((f) => (
    <option key={f.id} value={f.name}>
      {label(f.name)}
    </option>
  ));
  const numeric = fields.filter((f) => /INT|REAL|NUM|FLOAT|DOUBLE|DEC/iu.test(f.type));
  const control = "h-8 min-w-0 max-w-48 rounded-md bg-muted px-2 text-xs max-sm:h-11";
  const visible = fields.filter((f) => !query.fields || query.fields.includes(f.name));
  return (
    <main className="flex h-dvh min-h-0 flex-col bg-background text-foreground">
      <header className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-2">
        <select
          aria-label={t("views")}
          className={control}
          value={view.id}
          onChange={(e) => update(views.find((v) => v.id === e.target.value) ?? initial)}
        >
          <option value="">{t("table")}</option>
          {views.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        <Input
          className="min-w-32 flex-1 max-sm:h-11"
          type="search"
          placeholder={t("searchRecords")}
          value={query.search ?? ""}
          onChange={(e) => change({ ...query, search: e.target.value })}
        />
        {table.events || query.dateField ? (
          <>
            <select
              aria-label={table.events ? t("viewedDay") : t("date")}
              className={control}
              value={date.value}
              onChange={(e) => {
                if (e.target.value !== "fixed")
                  change({ ...query, date: e.target.value as NonNullable<BaseQuery["date"]> });
              }}
            >
              {date.label ? <option value="fixed">{date.label}</option> : null}
              {aggregate?.group !== "@viewed" ? <option value="all">{t("dateAll")}</option> : null}
              <option value="today">{t("dateToday")}</option>
              <option value="yesterday">{t("dateYesterday")}</option>
              <option value="last7">{t("dateWeek")}</option>
              <option value="last30">{t("dateMonth")}</option>
            </select>
            {!aggregate && query.date && query.date !== "all" ? (
              <span className="text-xs text-muted-foreground">{init.timeZone}</span>
            ) : null}
          </>
        ) : null}
        <select
          aria-label={t("chartType")}
          className={control}
          value={chart}
          onChange={(e) => setChart(e.target.value as PersonalBaseView["chart"])}
        >
          {(["table", "line", "bar", "pie"] as const).map((k) => (
            <option value={k} key={k}>
              {t(k)}
            </option>
          ))}
        </select>
        <Button
          size="icon-lg"
          variant={panel ? "secondary" : "ghost"}
          aria-label={t("editView")}
          onClick={() => setPanel(!panel)}
        >
          <SlidersHorizontal />
        </Button>
      </header>
      {panel ? (
        <section className="flex max-h-[40vh] shrink-0 flex-wrap items-center gap-2 overflow-auto px-3 pb-3">
          <Input
            className="w-44"
            placeholder={t("personalView")}
            value={view.name}
            onChange={(e) => setView({ ...view, name: e.target.value })}
          />
          <Button
            variant="secondary"
            disabled={!view.name.trim() || saving || incompatible}
            onClick={() => void persist(false)}
          >
            {t("newView")}
          </Button>
          {view.id ? (
            <>
              <Button
                disabled={!view.name.trim() || saving || incompatible}
                onClick={() => void persist(true)}
              >
                {t("saveViewChanges")}
              </Button>
              <Button
                variant="ghost"
                disabled={saving}
                onClick={() =>
                  void perform(async () => {
                    setViews(await data.remove(view.id));
                    update(initial);
                  })
                }
              >
                {t("deleteView")}
              </Button>
            </>
          ) : null}
          <div className="flex w-full flex-wrap items-center gap-2">
            <select
              className={control}
              aria-label={t("filterColumn")}
              value={filter?.field ?? ""}
              onChange={(e) =>
                change({
                  ...query,
                  filters: e.target.value
                    ? [{ field: e.target.value, op: "contains", value: "" }]
                    : [],
                })
              }
            >
              <option value="">{t("filterRows")}</option>
              {options}
            </select>
            {filter ? (
              <Input
                className="w-44"
                placeholder={t("filterValue")}
                value={String(filter.value ?? "")}
                onChange={(e) =>
                  change({ ...query, filters: [{ ...filter, value: e.target.value }] })
                }
              />
            ) : null}
            {!table.events ? (
              <select
                className={control}
                aria-label={t("date")}
                value={query.dateField ?? ""}
                onChange={(e) => {
                  const { dateField: _dateField, date: _date, ...next } = query;
                  change(
                    e.target.value ? { ...next, dateField: e.target.value, date: "today" } : next,
                  );
                }}
              >
                <option value="">{t("dateAll")}</option>
                {options}
              </select>
            ) : null}
            {!aggregate ? (
              <select
                className={control}
                aria-label={t("groupColumn")}
                value={view.group ?? ""}
                onChange={(e) => {
                  const { group: prior, ...rest } = view;
                  const group = e.target.value;
                  const secondary =
                    query.sort?.filter((s) => s.field !== prior && s.field !== group) ?? [];
                  const sort = group ? [{ field: group, desc: false }, ...secondary] : secondary;
                  update({
                    ...rest,
                    ...(group ? { group } : {}),
                    query: {
                      ...query,
                      sort,
                      fields: [
                        ...new Set([...visible.map((f) => f.name), ...(group ? [group] : [])]),
                      ],
                    },
                  });
                }}
              >
                <option value="">{t("noGrouping")}</option>
                {options}
              </select>
            ) : null}
            {!aggregate ? (
              <label className="flex items-center gap-2 text-xs">
                {t("columnWidth")}
                <input
                  type="range"
                  min="80"
                  max="640"
                  value={view.widths["*"] ?? 180}
                  onChange={(e) =>
                    setView({ ...view, widths: { "*": clampColumnWidth(Number(e.target.value)) } })
                  }
                />
              </label>
            ) : null}
          </div>
          {!aggregate ? (
            <details className="w-full text-xs">
              <summary>{t("fields")}</summary>
              <div className="flex flex-wrap gap-x-4">
                {fields.map((f) => {
                  const checked = visible.includes(f);
                  return (
                    <label key={f.id} className="flex items-center gap-1 py-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={checked && (visible.length === 1 || f.name === view.group)}
                        onChange={() =>
                          change({
                            ...query,
                            fields: fields
                              .filter((c) => (c === f ? !checked : visible.includes(c)))
                              .map((c) => c.name),
                          })
                        }
                      />
                      {label(f.name)}
                    </label>
                  );
                })}
              </div>
            </details>
          ) : null}
        </section>
      ) : null}
      {aggregate ? (
        <div className="flex flex-wrap items-center gap-2 px-3 pb-2">
          <select
            aria-label={t("chart")}
            className={control}
            value={aggregate.group}
            onChange={(e) => {
              const group = e.target.value;
              change({
                ...query,
                aggregate: group === "@viewed" ? { group, fn: "count" } : { ...aggregate, group },
                ...(group === "@viewed" && (!query.date || query.date === "all")
                  ? { date: "last7" }
                  : {}),
              });
            }}
          >
            {table.events ? <option value="@viewed">{t("viewedDay")}</option> : null}
            {options}
          </select>
          {aggregate.group !== "@viewed" ? (
            <select
              className={control}
              aria-label={t("columnStats")}
              value={
                aggregate.fn === "sum"
                  ? "sum:" + aggregate.field
                  : query.distinct
                    ? "unique:" + query.distinct
                    : "count"
              }
              onChange={(e) => {
                const v = e.target.value;
                const { distinct: _distinct, ...rest } = query;
                change({
                  ...rest,
                  aggregate: v.startsWith("sum:")
                    ? { group: aggregate.group, fn: "sum", field: v.slice(4) }
                    : { group: aggregate.group, fn: "count" },
                  ...(v.startsWith("unique:") ? { distinct: v.slice(7) } : {}),
                });
              }}
            >
              <option value="count">{t("count")}</option>
              {numeric.map((f) => (
                <option key={f.id} value={"sum:" + f.name}>
                  {t("sum")} · {f.label}
                </option>
              ))}
              {fields.map((f) => (
                <option key={f.id} value={"unique:" + f.name}>
                  {t("baseUnique")} · {f.label}
                </option>
              ))}
            </select>
          ) : null}
          <span className="text-xs text-muted-foreground">{init.timeZone}</span>
        </div>
      ) : null}
      {incompatible || error ? (
        <div role="alert" className="flex items-center gap-2 p-4 text-sm">
          {incompatible ? t("repairView") : t("viewLoadFailed")}
          <Button
            variant="outline"
            onClick={() => {
              if (incompatible) update({ ...view, columns: initial.columns });
              setVersion((v) => v + 1);
            }}
          >
            {t("retry")}
          </Button>
        </div>
      ) : null}
      {!page && !error && !incompatible ? (
        <p className="p-4 text-muted-foreground">{t("loading")}</p>
      ) : null}
      {page && !page.rows.length ? (
        <p className="p-4 text-sm">{page.complete ? t("noRows") : t("basePartial")}</p>
      ) : null}
      {page && page.rows.length > 0 && chart !== "table" ? (
        <div className="chart-view min-h-0 flex-1 overflow-auto">
          <ChartGraphic
            kind={chart}
            theme={init.theme}
            name={view.name || t("chart")}
            rows={page.rows.map((r) => ({
              label: String(r.category ?? t("unassigned")),
              value: r.amount === null ? null : Number(r.amount),
            }))}
          />
          <details className="chart-values">
            <summary>{t("chartValues")}</summary>
            <table>
              <tbody>
                {page.rows.map((row) => (
                  <tr key={JSON.stringify(row.category)}>
                    <th>{String(row.category ?? t("unassigned"))}</th>
                    <td>{String(row.amount ?? "")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      ) : null}
      {page && chart === "table" ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full table-fixed text-start text-sm">
            <thead className="sticky top-0 z-10 bg-background">
              <tr>
                <th className="w-11" aria-label={t("selectRows")} />
                {visible.map((field) => (
                  <th
                    key={field.id}
                    style={{ width: view.widths[field.id] ?? view.widths["*"] ?? 180 }}
                    className="text-start font-medium"
                  >
                    <Button
                      variant="ghost"
                      className="max-w-full"
                      onClick={() => sortBy(field.name)}
                    >
                      <span className="truncate">{label(field.name)}</span>
                      {sort?.field === field.name ? sort.desc ? <ArrowDown /> : <ArrowUp /> : null}
                    </Button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.rows.map((row, index) => {
                const record = page.keys[index];
                const checked =
                  !!record &&
                  selected.some((r) => r.key === record.key && r.revision === record.revision);
                return (
                  <Fragment key={record?.key ?? index}>
                    {view.group &&
                    (index === 0 || row[view.group] !== page.rows[index - 1]?.[view.group]) ? (
                      <tr className="bg-muted">
                        <th className="px-3 py-2 text-start" colSpan={visible.length + 1}>
                          {label(view.group)} · {String(row[view.group] ?? t("unassigned"))}
                        </th>
                      </tr>
                    ) : null}
                    <tr className={checked ? "bg-muted" : "border-t border-border hover:bg-muted"}>
                      <td>
                        {record ? (
                          <label className="grid size-11 place-items-center">
                            <input
                              type="checkbox"
                              aria-label={t("selectRow", { count: index + 1 })}
                              checked={checked}
                              onChange={() =>
                                setSelected(
                                  checked
                                    ? selected.filter((r) => r.key !== record.key)
                                    : [...selected, record],
                                )
                              }
                            />
                          </label>
                        ) : null}
                      </td>
                      {visible.map((f) => (
                        <td
                          key={f.id}
                          className="max-w-0 truncate px-2 py-2"
                          aria-label={String(row[f.name] ?? "")}
                        >
                          {String(row[f.name] ?? "")}
                        </td>
                      ))}
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <footer className="mt-auto flex shrink-0 flex-wrap items-center gap-2 px-3 py-2">
        {selected.length ? (
          <Button variant="ghost" onClick={() => setSelected([])}>
            {t("selectedRowsCount", { count: selected.length })} ×
          </Button>
        ) : null}
        {history.length || page?.cursor ? (
          <>
            <Button
              variant="ghost"
              aria-label={t("previousRecords")}
              disabled={!history.length}
              onClick={() => setHistory(history.slice(0, -1))}
            >
              ‹
            </Button>
            <span className="text-xs tabular-nums">
              {t("recordPage", { number: history.length + 1 })}
            </span>
            <Button
              variant="ghost"
              aria-label={t("nextRecords")}
              disabled={!page?.cursor}
              onClick={() => {
                if (page?.cursor) setHistory([...history, page.cursor]);
              }}
            >
              ›
            </Button>
          </>
        ) : null}
        {page && !page.complete && (!page.cursor || aggregate) ? (
          <span className="text-xs text-muted-foreground">{t("basePartial")}</span>
        ) : null}
        <Button
          className="ms-auto"
          size="pill"
          disabled={saving || !page || !page.rows.length || result?.version !== version}
          onClick={() =>
            void perform(async () => {
              await data.ask(query, selected);
            })
          }
        >
          {t("askBase")}
        </Button>
      </footer>
    </main>
  );
}
export async function startBaseView(root: Root) {
  const data = createBaseDataSource();
  const init = await data.init();
  document.documentElement.lang = baseLocale(init.locale);
  document.documentElement.dataset.theme = init.theme;
  await initBaseLocale(init.locale);
  root.render(
    <BaseLocaleProvider>
      <IndependentBase init={init} data={data} />
    </BaseLocaleProvider>,
  );
}
