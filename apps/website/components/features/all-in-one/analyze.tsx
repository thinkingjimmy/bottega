/**
 * [INPUT]: The Docs limit, editable storage estimates and the example session counts.
 * [OUTPUT]: Four linked views of one sample dataset in a browsable workspace strip.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { D, Stroke } from "../../icons";
import { Hint } from "./annotation";
import { biggestDrop, duration, initialRows, sessions, total, trails } from "@/lib/weekend-atlas";
import { FileLink, Pane, Prompt, Tabs, Workspace, useGuide } from "./workspace";

function Filter({
  values,
  index,
  choose,
  target,
}: {
  values: string[];
  index: number;
  choose: (i: number) => void;
  target: string;
}) {
  return (
    <div className="at-filter">
      {values.map((name, i) => (
        <button
          type="button"
          key={name}
          data-anchor={
            i === (index === values.length - 1 ? Math.max(0, index - 1) : values.length - 1)
              ? target
              : undefined
          }
          aria-pressed={i === index}
          onClick={() => choose(i)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
function Insight({ children }: { children: ReactNode }) {
  return (
    <p className="at-insight">
      <Stroke d={D.info} size={15} />
      {children}
    </p>
  );
}
type Data = { limit: number; rows: number[][] };
function Storage({
  limit,
  rows,
  lean,
  filter,
}: { lean: boolean; filter: (v: boolean) => void } & Data) {
  const { copy } = useGuide();
  const [selected, select] = useState(0);
  const values = rows.map((row) => (lean ? [...row.slice(0, 2), 0] : row));
  const totals = values.map(total);
  const max = Math.max(...totals, limit, 1) * 1.11;
  const over = totals.filter((n) => n > limit).length;
  return (
    <div className="at-report">
      <div className="at-report-title">
        Offline storage
        <Filter
          values={["All files", "No photos"]}
          index={+lean}
          choose={(i) => filter(!!i)}
          target="photos"
        />
      </div>
      <div className="at-summary">
        <p>
          <strong>{total(totals).toFixed(1)}</strong> <b>MB</b> across five trails
        </p>
        <Hint title={copy.sizes[lean ? 1 : 0]} target="photos" boxed onClick={() => filter(!lean)}>
          {copy.sizes[lean ? 3 : 2].replace("{limit}", String(limit))}
        </Hint>
      </div>
      <div className="at-bars">
        <div>
          Trail<span>Download size</span>MB
        </div>
        {trails.map((name, i) => (
          <button type="button" key={name} aria-pressed={selected === i} onClick={() => select(i)}>
            {name}
            <span>
              {values[i].map((v, j) => (
                <i key={j} style={{ width: (v / max) * 100 + "%" }} />
              ))}
              <em style={{ left: (limit / max) * 100 + "%" }} />
            </span>
            <b>{totals[i].toFixed(1)}</b>
          </button>
        ))}
      </div>
      <div className="at-key">
        <span>Map</span>
        <span>Elevation</span>
        <span>Photos</span>┊{limit} MB
      </div>
      <div className="at-breakdown">
        <span>
          <b>{trails[selected]}</b>
          {totals[selected].toFixed(1)} MB
        </span>
        {values[selected].map((v, i) => (
          <span key={i}>
            {["Map", "Elevation", "Photos"][i]}
            <b>{v.toFixed(1)} MB</b>
          </span>
        ))}
      </div>
      <Insight>
        {over
          ? over + " of 5 trails exceed the " + limit + " MB cellular limit."
          : "All five trails fit within the " + limit + " MB limit."}
      </Insight>
    </div>
  );
}

type Update = (row: number, col: number, n: number) => void;
function Sheet({ rows, limit, change, reset }: Data & { change: Update; reset: () => void }) {
  const { copy } = useGuide();
  const [cell, select] = useState("E2");
  const [draft, edit] = useState<string>();
  const trial = rows[0][2] === 4 ? 10 : 4;
  const extended = rows.map((row) => [...row, total(row)]);
  const columns = extended[0].map((_, i) => extended.map((row) => row[i]));
  const row = Number(cell.slice(1));
  const formula = cell.startsWith("E")
    ? "=SUM(B" + row + ":D" + row + ")"
    : (draft ?? rows[row - 2]["BCD".indexOf(cell[0])]);
  const stats = [
    ["All trails", total],
    ["Smallest", (vs: number[]) => Math.min(...vs)],
    ["Largest", (vs: number[]) => Math.max(...vs)],
    ["Average", (vs: number[]) => total(vs) / vs.length],
  ] as const;
  return (
    <div className="at-sheet">
      <div className="at-ribbon">
        <button type="button" onClick={reset} aria-label="Reset estimates">
          <Stroke d={D.rotateCcw} size={14} />
        </button>
        123 <Stroke d={D.chevronDown} size={11} /> General　<b>B</b> <i>I</i> <u>U</u>　
        <Stroke d={D.table} size={14} />
        <Stroke d={D.sigma} size={14} />
      </div>
      <div className="at-formula">
        {cell} <i>ƒx</i> {formula}
      </div>
      <Hint
        title={copy.sheet[0].replace("{size}", String(trial))}
        target="photo"
        side="down"
        boxed
        onClick={() => {
          select("D2");
          change(0, 2, trial);
        }}
      >
        {copy.sheet[1]}
      </Hint>
      <table>
        <thead>
          <tr>
            <th />
            {[..."ABCDE"].map((l) => (
              <th key={l} data-focus={cell[0] === l}>
                {l}
              </th>
            ))}
          </tr>
          <tr>
            <th>1</th>
            {["Trail", "Map", "Elev.", "Photos", "Total MB"].map((c) => (
              <td key={c}>{c}</td>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={trails[i]}>
              <th data-focus={row === i + 2}>{i + 2}</th>
              <td>{trails[i]}</td>
              {r.map((n, j) => {
                const id = "BCD"[j] + (i + 2);
                return (
                  <td key={id} data-cell={cell === id}>
                    <input
                      aria-label={
                        id + " " + trails[i] + " " + ["map", "elevation", "photos"][j] + " MB"
                      }
                      data-anchor={id === "D2" ? "photo" : undefined}
                      inputMode="decimal"
                      value={cell === id && draft !== undefined ? draft : n.toFixed(1)}
                      onFocus={(e) => {
                        select(id);
                        edit(undefined);
                        e.target.select();
                      }}
                      onChange={(e) => {
                        const value = e.target.value.replace(",", ".");
                        if (/^\d{0,3}(\.\d?)?$/.test(value)) {
                          edit(value);
                          if (value && value !== ".") change(i, j, Number(value));
                        }
                      }}
                      onBlur={() => edit(undefined)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                    />
                  </td>
                );
              })}
              <td data-cell={cell === "E" + (i + 2)} data-over={total(r) > limit}>
                <button type="button" onClick={() => select("E" + (i + 2))}>
                  {total(r).toFixed(1)}
                </button>
              </td>
            </tr>
          ))}
          {stats.map(([label, calc], i) => (
            <tr key={label}>
              <th>{7 + i}</th>
              <td>{label}</td>
              {columns.map((col, j) => (
                <td key={j}>{calc(col).toFixed(1)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="at-sheet-footer">
        <Stroke d={D.plus} size={15} /> Trail sizes
      </div>
    </div>
  );
}

function TimeReport({
  rows,
  speed,
  change,
  trail,
  select,
}: {
  rows: number[][];
  speed: number;
  change: (n: number) => void;
  trail: number;
  select: (i: number) => void;
}) {
  const { copy } = useGuide();
  const full = total(rows[trail]),
    base = total(rows[trail].slice(0, 2));
  const trial = speed === 1 ? 10 : 1;
  const max = Math.max(20, Math.ceil((full * 8) / 20) * 20);
  const x = (v: number) => ((v - 1) / 9) * 100;
  const y = (mb: number, v: number) => 100 - ((mb * 8) / v / max) * 100;
  return (
    <div className="at-report">
      <div className="at-report-title">
        Time to save
        <select value={trail} aria-label="Trail" onChange={(e) => select(Number(e.target.value))}>
          {trails.map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <div className="at-times">
        <span>
          With photos<b>{duration(full, speed)}</b>
        </span>
        <span>
          Without photos<b>{duration(base, speed)}</b>
        </span>
      </div>
      <div className="at-graph">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} style={{ top: i * 25 + "%" }}>
            {duration((max * (4 - i)) / 32, 1)}
          </span>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {[full, base].map((size, i) => (
            <polyline
              key={i}
              fill="none"
              stroke={i ? "var(--gold)" : "var(--pine)"}
              vectorEffect="non-scaling-stroke"
              strokeWidth="2.4"
              strokeDasharray={i ? "5 4" : undefined}
              points={Array.from(
                { length: 91 },
                (_, n) => x(1 + n / 10).toFixed(2) + "," + y(size, 1 + n / 10).toFixed(2),
              ).join(" ")}
            />
          ))}
        </svg>
        <div style={{ left: x(speed) + "%" }}>
          <b style={{ top: y(full, speed) + "%" }} />
          <b style={{ top: y(base, speed) + "%" }} />
        </div>
        {[1, 2, 4, 6, 8, 10].map((n) => (
          <small key={n} style={{ left: x(n) + "%" }}>
            {n}
          </small>
        ))}
        <i data-anchor="rate" style={{ top: y(full, trial) + "%", left: x(trial) + "%" }} />
        <Hint
          title={copy.speed[0].replace("{rate}", String(trial))}
          target="rate"
          boxed
          onClick={() => change(trial)}
        >
          {copy.speed[1].replace("{rate}", String(trial)).replace("{time}", duration(full, trial))}
        </Hint>
      </div>
      <label className="at-slider">
        Connection speed <b>{speed} Mbps</b>
        <input
          type="range"
          min="1"
          max="10"
          step=".5"
          value={speed}
          onChange={(e) => change(Number(e.target.value))}
        />
      </label>
      <Insight>
        Skipping photos saves about {duration(rows[trail][2], speed)} at this speed.
      </Insight>
    </div>
  );
}

const networks = ["All", "Wi-Fi", "Cellular"];
function Funnel({ network, choose }: { network: number; choose: (i: number) => void }) {
  const { copy } = useGuide();
  const [band, select] = useState<number>();
  const data = sessions[network],
    current = band ?? biggestDrop(data);
  const rate = (n: number) => Math.round((n / data[0]) * 1000) / 10 + "%";
  const actions = ["opened a trail", "tapped Save", "started the download", "saved the trail"];
  function change(n: number) {
    choose(n);
    select(undefined);
  }
  return (
    <div className="at-report">
      <div className="at-report-title">
        Trail saves
        <Filter target="network" index={network} choose={change} values={networks} />
      </div>
      <div className="at-summary">
        <p>
          <strong>{rate(data[3])}</strong> saved the trail
          <br />
          {data[3]} of {data[0].toLocaleString("en-US")} sessions
        </p>
        <Hint
          title={copy.network[network === 2 ? 1 : 0]}
          target="network"
          boxed
          onClick={() => change(network === 2 ? 1 : 2)}
        >
          {copy.network[network === 2 ? 3 : 2]}
        </Hint>
      </div>
      <div className="at-funnel">
        {data.map((n, i) => (
          <button type="button" key={i} aria-pressed={i === current} onClick={() => select(i)}>
            <span style={{ height: rate(n) }}>
              <b>
                {n.toLocaleString("en-US")}
                <small>{rate(n)}</small>
              </b>
            </span>
            {["Opened trail", "Tapped save", "Downloading", "Saved"][i]}
          </button>
        ))}
      </div>
      <small>Example data　·　14 days　·　{networks[network]}</small>
      <Insight>
        {current
          ? data[current - 1] -
            data[current] +
            " sessions ended after hikers " +
            actions[current - 1] +
            " and before they " +
            actions[current] +
            "."
          : data[0] + " sample sessions began with a trail view."}
      </Insight>
    </div>
  );
}

const names = ["Download sizes", "Storage model", "Slow connections", "Unfinished saves"];
const titles = ["Download report", "Trail sizes", "Download time", "Save funnel"];

export function Analyze({
  limit,
  rows,
  setRows,
  tab,
  choose,
}: Data & {
  setRows: Dispatch<SetStateAction<number[][]>>;
  tab: number;
  choose: (v: number) => void;
}) {
  const { copy } = useGuide();
  const [lean, filter] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [trail, pick] = useState(0);
  const [network, compare] = useState(0);
  const change: Update = (i, j, n) =>
    setRows((current) =>
      current.map((row, r) => (r === i ? row.map((v, c) => (c === j ? n : v)) : row)),
    );
  const over = trails.filter((_, i) => total(lean ? rows[i].slice(0, 2) : rows[i]) > limit);
  const reports = [
    {
      question: "Which trails will trigger the cellular warning?",
      answer: over.length
        ? new Intl.ListFormat("en-US").format(over) +
          (over.length === 1 ? " is" : " are") +
          " over the " +
          limit +
          " MB limit. The dashed line marks the limit from your brief."
        : "All five trails fit within the " + limit + " MB limit in your brief.",
      tip: "Compare the full downloads with the maps and elevation profiles alone.",
      link: "Edit the size estimates",
      to: 1,
      example: {
        prompt: "Show me the totals without photos.",
        reply: "The report now counts just maps and elevation data.",
        apply: () => filter(true),
      },
      view: <Storage rows={rows} limit={limit} lean={lean} filter={filter} />,
    },
    {
      question: "What if we compress the photos on Pine Loop?",
      answer:
        "Each row adds up the map, elevation profile and photos for one trail. Edit a cell to update the reports.",
      tip: "Try 4 MB in D2. Pine Loop currently takes " + total(rows[0]).toFixed(1) + " MB.",
      link: "Compare the new totals",
      to: 0,
      example: {
        prompt: "Reduce the Pine Loop photos to 4 MB.",
        reply: "I updated D2. The total includes that change.",
        apply: () => change(0, 2, 4),
      },
      view: <Sheet rows={rows} limit={limit} change={change} reset={() => setRows(initialRows)} />,
    },
    {
      question: "What if a hiker has a weak signal at the trailhead?",
      answer:
        "I used the sizes in the sheet to estimate how long each trail takes to save, with and without photos.",
      tip: "Choose a trail, then move the speed slider. The estimate assumes a steady connection.",
      link: "Edit file sizes",
      to: 1,
      example: {
        prompt: "Show Pine Loop at 1 Mbps.",
        reply: "The two lines compare the same trail with and without photos.",
        apply: () => {
          pick(0);
          setSpeed(1);
        },
      },
      view: <TimeReport rows={rows} speed={speed} change={setSpeed} trail={trail} select={pick} />,
    },
    {
      question: "Where do hikers give up when they try to save a trail?",
      answer:
        "I split the sample sessions by connection. Compare Wi-Fi and cellular to see where the biggest drop happens.",
      tip: "Select a step to see how many sessions ended just before it.",
      link: "Check download times",
      to: 2,
      example: {
        prompt: "Compare just the cellular sessions.",
        reply: "The chart now shows cellular sessions only.",
        apply: () => compare(2),
      },
      view: <Funnel network={network} choose={compare} />,
    },
  ];
  return (
    <>
      <Tabs
        items={copy.reports}
        short={copy.shortReports}
        icons={[D.chartColumn, D.table, D.history, D.funnel]}
        active={tab}
        choose={choose}
        label={copy.steps[3]}
      />
      <div className="at-carousel">
        {reports.map(({ question, answer, tip, link, to, example, view }, i) => {
          const tool = i === 1 ? "sheets" : "data";
          const offset = (i - tab + 4) % 4;
          return (
            <div key={names[i]} className="at-slide" data-offset={offset}>
              <div inert={tab !== i}>
                <Workspace
                  title={names[i]}
                  step={3}
                  example={example}
                  chat={
                    <>
                      <Prompt>{question}</Prompt>
                      <p>{answer}</p>
                      <FileLink tool={tool}>{titles[i]}</FileLink>
                      <p>{tip}</p>
                      <button type="button" className="at-link" onClick={() => choose(to)}>
                        {link} ↗
                      </button>
                    </>
                  }
                >
                  <Pane tool={tool} title={titles[i]} example={example}>
                    {view}
                  </Pane>
                </Workspace>
              </div>
              {offset % 2 === 1 && (
                <button
                  className="at-peek"
                  type="button"
                  aria-label={copy.reports[i]}
                  tabIndex={-1}
                  onClick={() => choose(i)}
                />
              )}
            </div>
          );
        })}
      </div>
      <p className="at-base">
        <Stroke d={D.database} size={18} />
        {copy.base}
      </p>
    </>
  );
}
