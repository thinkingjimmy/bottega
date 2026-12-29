/**
 * [INPUT]: SQLite aggregate results, theme tokens, and ECharts.
 * [OUTPUT]: A bar, line, or pie chart with a matching accessible values table.
 * [POS]: Loads only when a chart view is opened.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef } from "react";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { init, use, type EChartsCoreOption } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { Button } from "../../components/controls/button";
import { baseCellText } from "../../core/model/base-values";
import { useResource } from "../../data/live";
import { chartValues } from "../../data/queries";
import { ReadError, type ViewProps } from "./common";
import { useBaseText } from "../i18n/translate";

use([BarChart, LineChart, PieChart, GridComponent, TooltipComponent, CanvasRenderer]);

export default function ChartView({
  table,
  view,
  revision,
  theme,
  mobile = false,
  editView,
}: ViewProps<"chart"> & {
  theme: "light" | "dark";
  mobile?: boolean;
  editView?: (() => void) | undefined;
}) {
  const t = useBaseText();
  const { config } = view;
  const resource = useResource(JSON.stringify([table.name, view.id, config]), revision, () =>
    chartValues(table, config),
  );
  const column = table.columns.find(({ id }) => id === config.x);
  const yColumn = table.columns.find(({ id }) => id === config.y.column);
  const rows = resource?.data;
  const unassigned = t("unassigned");

  return (
    <div className="chart-view" data-mobile={mobile ? "" : undefined}>
      {mobile ? (
        <div className="mobile-chart-meta">
          <span>
            {column?.name ?? config.x} × {yColumn?.name ?? config.y.column} ({t(config.y.aggregate)}
            )
          </span>
          {editView ? (
            <Button type="button" variant="outline" size="sm" onClick={editView}>
              {t(config.chart)}
            </Button>
          ) : null}
        </div>
      ) : null}
      {resource?.error ? <ReadError error={resource.error} /> : null}
      {rows?.length === 0 ? <p className="empty">{t("noRows")}</p> : null}
      {rows?.length ? (
        <>
          <ChartGraphic
            name={view.name}
            kind={config.chart}
            theme={theme}
            rows={rows.map((row) => ({
              label:
                (column ? baseCellText(column, row.label) : String(row.label ?? "")) || unassigned,
              value: row.value === null ? null : Number(row.value),
            }))}
          />
          <details className="chart-values" open={mobile || undefined}>
            <summary>{t("chartValues")}</summary>
            <table aria-label={t("chartValues")}>
              <thead>
                <tr>
                  <th scope="col">{column?.name ?? config.x}</th>
                  <th scope="col">{yColumn?.name ?? config.y.column}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={JSON.stringify(row.label)}>
                    <th scope="row">
                      {(column ? baseCellText(column, row.label) : String(row.label ?? "")) ||
                        unassigned}
                    </th>
                    <td>{String(row.value ?? "")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      ) : null}
    </div>
  );
}

export function ChartGraphic({
  name,
  kind,
  theme,
  rows,
}: {
  name: string;
  kind: "bar" | "line" | "pie";
  theme: "light" | "dark";
  rows: readonly { label: string; value: number | null }[];
}) {
  const graphic = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = graphic.current;
    if (!node || !rows?.length) return;
    const palette = getComputedStyle(document.documentElement);
    const foreground =
      palette.getPropertyValue("--fg-muted").trim() || (theme === "dark" ? "#b9aec9" : "#655b72");
    const border = palette.getPropertyValue("--border").trim();
    const accent = palette.getPropertyValue("--accent").trim();
    const chart = init(node, undefined, { renderer: "canvas" });
    const options: EChartsCoreOption = {
      animation: false,
      tooltip: { confine: true, renderMode: "richText" },
      color: [accent, "#4084b1", "#b25e81", "#31826f", "#bd803d", "#7f70ab"],
      textStyle: { color: foreground, fontFamily: palette.fontFamily },
      ...(kind === "pie"
        ? {
            series: [
              {
                type: "pie",
                radius: ["36%", "70%"],
                data: rows.map((row) => ({
                  name: row.label,
                  value: row.value === null ? null : Number(row.value),
                })),
              },
            ],
          }
        : {
            grid: { left: 54, right: 18, top: 20, bottom: 60 },
            xAxis: {
              type: "category",
              data: rows.map((row) => row.label),
              axisLabel: { color: foreground, overflow: "truncate", width: 75 },
            },
            yAxis: {
              type: "value",
              axisLabel: { color: foreground },
              splitLine: { lineStyle: { color: border } },
            },
            series: [
              {
                type: kind,
                data: rows.map((row) => (row.value === null ? null : Number(row.value))),
              },
            ],
          }),
    };
    chart.setOption(options);
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(node);
    return () => {
      resize.disconnect();
      chart.dispose();
    };
  }, [kind, rows, theme]);

  return <div ref={graphic} className="chart-canvas" role="img" aria-label={name} />;
}
