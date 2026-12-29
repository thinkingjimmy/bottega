/**
 * [INPUT]: The status, a language and the current time.
 * [OUTPUT]: The page as one HTML document.
 * [POS]: Every word comes from text.ts, so nothing here needs escaping. Colors match apps/website/app/styles/tokens.css.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-date -- The status page is a small Worker without Effect, so that it stays up on its own.
import { MINUTE } from "./env.ts";
import { HISTORY_DAYS, type Incident, type ServiceStatus, type Status } from "./history.ts";
import { type Locale, LOCALES, TEXT, type Text, websiteUrl } from "./text.ts";

// The colors and the wordmark of the website (apps/website/app/styles/tokens.css).
const STYLE = `
*{box-sizing:border-box;margin:0}
:root{color-scheme:light;--ground:#f5f5f5;--card:#fff;--ink:#0a0a0a;--ink-2:#525252;--ink-3:#737373;--ok:#10b981;--none:#ececec;--slow:#b45309;--slow-bar:#d97706;--down:#dc2626}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--ground:#0a0a0a;--card:#171717;--ink:#fafafa;--ink-2:#a3a3a3;--ink-3:#8f8f8f;--ok:#34d399;--none:#262626;--slow:#fbbf24;--slow-bar:#fbbf24;--down:#f87171}}
body{background:var(--ground);color:var(--ink);font:15px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI","Helvetica Neue","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
.page{max-width:720px;margin:0 auto;padding:0 24px 48px}
a{color:inherit;text-decoration:none}
a:hover{color:var(--ink)}
a:focus-visible{outline:2px solid var(--ink);outline-offset:3px;border-radius:4px}
header{display:flex;align-items:center;justify-content:space-between;height:52px;font-size:14px;color:var(--ink-2)}
.mark{display:block;width:83px;height:26px;translate:0 -2px;background:var(--ink);-webkit-mask:url(/bottega-wordmark.png) left center/contain no-repeat;mask:url(/bottega-wordmark.png) left center/contain no-repeat}
h1{margin-top:52px;font-size:36px;line-height:1.15;font-weight:600;letter-spacing:-.025em;text-wrap:balance}
h1.down{color:var(--down)}h1.slow{color:var(--slow)}
.sub{margin-top:12px;color:var(--ink-2)}
.sub,.foot,.past span{font-variant-numeric:tabular-nums}
.note,.list{background:var(--card);border-radius:14px}
.note{margin-top:24px;padding:16px 24px;text-wrap:pretty}
.list{margin-top:36px;padding:6px 24px}
.note+.list{margin-top:16px}
.row{padding:20px 0}
.top{display:flex;justify-content:space-between;align-items:baseline;gap:16px}
.row h2{font-size:15px;font-weight:600}
.state{display:inline-flex;align-items:center;gap:8px;flex:none;font-size:14px;color:var(--ink-2)}
.state::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--none)}
.state.ok::before{background:var(--ok)}
.state.slow{color:var(--slow);font-weight:600}.state.slow::before{background:var(--slow-bar)}
.state.down{color:var(--down);font-weight:600}.state.down::before{background:var(--down)}
.bars{display:flex;gap:2px;height:28px;margin-top:12px}
.bars i{flex:1;min-width:0;border-radius:2px;background:var(--ok)}
.bars .unknown{background:var(--none)}.bars .slow{background:var(--slow-bar)}.bars .down{background:var(--down)}
.foot{display:flex;justify-content:space-between;gap:12px;margin-top:8px;font-size:13px;color:var(--ink-3)}
.half{display:none}
.past h2{margin:44px 0 16px;font-size:18px;font-weight:600;letter-spacing:-.01em}
.past p{display:flex;justify-content:space-between;gap:16px}
.past p+p{margin-top:14px}
.past span{font-size:14px;color:var(--ink-2)}
footer{display:flex;flex-wrap:wrap;gap:8px 20px;margin-top:56px;font-size:13px;color:var(--ink-3)}
footer [aria-current]{color:var(--ink)}
@media (max-width:560px){
.page{padding:0 20px 36px}
h1{margin-top:32px;font-size:30px}
.note{padding:14px 18px}.list{margin-top:24px;padding:4px 18px}
.bars i:nth-child(-n+${HISTORY_DAYS / 2}){display:none}
.full{display:none}.half{display:inline}
.past p{display:block}.past span{display:block}
}`;

// Times leave the server in UTC. The browser writes them in the reader's own time zone.
const SCRIPT = `for(const t of document.querySelectorAll("time")){const o=t.dataset.day?{month:"short",day:"numeric"}:{};t.textContent=new Intl.DateTimeFormat(document.documentElement.lang,{...o,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(t.dateTime))}`;

const RECENT = 12 * 60 * MINUTE;

const moment = (at: number, now: number, locale: Locale, alwaysDay = false): string => {
  const withDay = alwaysDay || now - at > RECENT;
  const text = new Intl.DateTimeFormat(locale, {
    ...(withDay ? { month: "short", day: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  }).format(at);
  return `<time datetime="${new Date(at).toISOString()}"${withDay ? ' data-day="1"' : ""}>${text} UTC</time>`;
};

const duration = (from: number, to: number, text: Text): string => {
  const minutes = Math.max(1, Math.round((to - from) / MINUTE));
  return text.duration(Math.floor(minutes / 60), minutes % 60);
};

const percent = (value: number, locale: Locale): string =>
  new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(value / 100);

function serviceRow(
  { id, state, days, uptime }: ServiceStatus,
  text: Text,
  locale: Locale,
): string {
  const summary = uptime === null ? text.noData : text.uptime(percent(uptime, locale));
  return `<section class="row"><div class="top"><h2>${text.names[id]}</h2><span class="state ${state}">${text.states[state]}</span></div>
<div class="bars" role="img" aria-label="${text.names[id]}: ${summary}">${days.map((day) => `<i class="${day}"></i>`).join("")}</div>
<div class="foot"><span><span class="full">${text.daysAgo(HISTORY_DAYS)}</span><span class="half">${text.daysAgo(HISTORY_DAYS / 2)}</span></span><span>${summary}</span><span>${text.today}</span></div></section>`;
}

interface Head {
  readonly tone: "ok" | "slow" | "down" | "unknown";
  readonly title: string;
  readonly sub: string;
  readonly advice: string;
}

function headOf(status: Status | null, text: Text, locale: Locale, now: number): Head {
  const services = status?.services ?? [];
  const last = Math.max(0, ...services.map(({ checkedAt }) => checkedAt ?? 0));
  // An old reading is no news: an interruption counts only while the checks run.
  const bad =
    services.find(({ state }) => state === "down") ??
    services.find(({ state }) => state === "slow");
  if (bad !== undefined && (bad.state === "down" || bad.state === "slow")) {
    const incident: Incident | undefined = status?.open.find(({ service }) => service === bad.id);
    const since = incident
      ? text.since(moment(incident.startedAt, now, locale), duration(incident.startedAt, now, text))
      : "";
    const remoteWorks = services.some(({ id, state }) => id === "remote" && state === "ok");
    const adviceFor = (id: ServiceStatus["id"]) =>
      id === "login" && !remoteWorks ? text.loginOnly : text.advice[id];
    const others = services
      .filter((service) => service.id !== bad.id && service.state === "down")
      .map(({ id }) => adviceFor(id));
    return {
      tone: bad.state,
      title: text[bad.state][bad.id],
      sub: incident?.ownerTold
        ? since + (locale === "zh-CN" || locale === "ja" ? "" : " ") + text.told
        : since,
      advice: bad.state === "down" ? [adviceFor(bad.id), ...others].join("<br />") : "",
    };
  }
  if (services.length === 0 || services.some(({ state }) => state === "unknown"))
    return {
      tone: "unknown",
      title: text.unknown,
      sub: last === 0 ? "" : text.lastCheck(moment(last, now, locale)),
      advice: "",
    };
  return {
    tone: "ok",
    title: text.allGood,
    sub: text.everyMinute(moment(last, now, locale)),
    advice: "",
  };
}

export function renderPage(
  status: Status | null,
  locale: Locale,
  now: number,
  nonce: string,
): string {
  const text = TEXT[locale];
  const { tone, title, sub, advice } = headOf(status, text, locale, now);
  const past = status?.past ?? [];
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="refresh" content="60" />
<title>${tone === "ok" ? text.title : `${title} · ${text.title}`}</title>
<meta name="description" content="${text.title}" />
<link rel="icon" href="/favicon.ico" />
${LOCALES.map((other) => `<link rel="alternate" hreflang="${other}" href="https://status.getbottega.app/${other}/" />`).join("\n")}
<style>${STYLE}</style>
</head>
<body><div class="page">
<header><a class="mark" href="${websiteUrl(locale)}" aria-label="Bottega"></a><a href="${websiteUrl(locale)}">${text.back}</a></header>
<main>
<h1 class="${tone}">${title}</h1>
${sub && `<p class="sub">${sub}</p>`}
${advice && `<p class="note">${advice}</p>`}
${status === null ? "" : `<div class="list">${status.services.map((service) => serviceRow(service, text, locale)).join("\n")}</div>`}
${
  past.length === 0
    ? ""
    : `<section class="past"><h2>${text.past}</h2>${past
        .map(
          ({ service, kind, startedAt, endedAt }) =>
            `<p>${(kind === "down" ? text.pastDown : text.pastSlow)[service]}<span>${text.lasted(moment(startedAt, now, locale, true), duration(startedAt, endedAt ?? now, text))}</span></p>`,
        )
        .join("\n")}</section>`
}
</main>
<footer>${LOCALES.map((other) => `<a href="/${other}/" lang="${other}"${other === locale ? ' aria-current="page"' : ""}>${TEXT[other].label}</a>`).join("\n")}</footer>
</div><script nonce="${nonce}">${SCRIPT}</script></body>
</html>
`;
}
