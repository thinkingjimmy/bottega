/**
 * [INPUT]: The status, a language and the current time.
 * [OUTPUT]: A localized status page that is readable before the browser script loads.
 * [POS]: Serves the status Worker using trusted copy and a static export of the website footer.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-date -- The status page is a small Worker without Effect, so that it stays up on its own.
import { MINUTE, type ServiceId } from "./env.ts";
import { FOOTER } from "./footer.generated.ts";
import {
  HISTORY_DAYS,
  SHORT_HISTORY_DAYS,
  type Incident,
  type ServiceStatus,
  type Status,
} from "./history.ts";
import { type Locale, LOCALES, TEXT, type Text, websiteUrl } from "./text.ts";

const RECENT = 12 * 60 * MINUTE;

const moment = (
  at: number,
  now: number,
  locale: Locale,
  format: "date" | "datetime" | "auto" = "auto",
): string => {
  const withDay = format !== "auto" || now - at > RECENT;
  const text = new Intl.DateTimeFormat(locale, {
    ...(withDay ? { month: "short", day: "numeric" } : {}),
    ...(format === "date" ? {} : { hour: "2-digit", minute: "2-digit" }),
    hourCycle: "h23",
    timeZone: "UTC",
  }).format(at);
  const kind = format === "date" ? "date" : withDay ? "datetime" : "time";
  return `<time datetime="${new Date(at).toISOString()}" data-format="${kind}">${text}${format === "date" ? "" : " UTC"}</time>`;
};

const duration = (milliseconds: number, text: Text): string => {
  const minutes = Math.max(1, Math.round(milliseconds / MINUTE));
  return text.duration(Math.floor(minutes / 60), minutes % 60);
};

const percent = (value: number, locale: Locale): string =>
  new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(value / 100);

function icon(drawing: string, size: number, stroke = 1.9, name = ""): string {
  return `<svg aria-hidden="true" class="${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linejoin="round" stroke-linecap="round">${drawing}</svg>`;
}

const badges = {
  ok: icon('<path d="m5 12.5 4.5 4.4L19.3 7"/>', 24, 2.7),
  down: icon('<path d="M5.5 12h13"/>', 24, 2.9),
  slow: icon('<circle cx="12" cy="12" r="9"/><path d="M12 6.5V12l4 2.5"/>', 24, 2),
  unknown: icon('<path d="M6.5 8.8a5.6 5.6 0 0 1 11 1.1c0 3.9-5.5 3.9-5.5 7M12 20v.1"/>', 24, 2.5),
};

const services: Record<ServiceId, string> = {
  remote: '<rect x="2.5" y="3.5" width="19" height="13.5" rx="2.5"/><path d="M8 21h8m-4-4v4"/>',
  login:
    '<rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 1 1 8 0v3M12 14.5v2"/>',
  billing: '<rect x="2" y="4.5" width="20" height="15" rx="3"/><path d="M2 10h20M6 15h4"/>',
};

function serviceRow(
  { id, state, days, uptime, shortUptime }: ServiceStatus,
  text: Text,
  locale: Locale,
): string {
  const ratio = (value: number | null) =>
    value === null ? text.noData : text.uptime(percent(value, locale));
  const bars = days.map(({ state, durationMs }) => {
    const elapsed = durationMs ? ` data-duration="${duration(durationMs, text)}"` : "";
    return `<i class="${state}"${elapsed}></i>`;
  });
  return `<section class="service">
    <div class="svc-line">
      <h2>${icon(services[id], 21, 1.75, "svc-icon")}${text.names[id]}</h2>
      <span class="svc-text" data-state="${state}">${text.states[state]}</span>
    </div>
    <div class="timeline">
      <div class="bars" aria-hidden="true">${bars.join("")}</div>
      <input type="range" hidden aria-label="${text.names[id]} · ${text.inspect}" max="${days.length - 1}" value="${days.length - 1}" />
      <div class="reading" hidden aria-hidden="true"><b></b><span></span></div>
    </div>
    <div class="axis">
      <span class="full">${text.period(HISTORY_DAYS)}</span><span class="half">${text.period(SHORT_HISTORY_DAYS)}</span>
      <span class="ratio full">${ratio(uptime)}</span><span class="ratio half">${ratio(shortUptime)}</span>
      <span>${text.today}</span>
    </div>
  </section>`;
}

function pastRow(
  { service, kind, startedAt, endedAt }: Incident,
  text: Text,
  locale: Locale,
  now: number,
): string {
  if (endedAt === null) return "";
  const name = (kind === "down" ? text.pastDown : text.pastSlow)[service];
  return `<details class="record">
    <summary>
      <span class="record-date">${moment(startedAt, now, locale, "date")}</span>
      <span class="record-name">${name}</span>
      <span class="record-duration">${text.lasted(duration(endedAt - startedAt, text))}</span>
      ${icon('<path d="m6 9 6 6 6-6"/>', 17, 1.9, "reveal")}
    </summary>
    <div class="record-detail">
      <span>${text.start} ${moment(startedAt, now, locale, "datetime")}</span>
      <span>${text.end} ${moment(endedAt, now, locale, "datetime")}</span>
    </div>
  </details>`;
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
      ? text.since(
          moment(incident.startedAt, now, locale),
          duration(now - incident.startedAt, text),
        )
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
      advice:
        bad.state === "down"
          ? [adviceFor(bad.id), ...others].join("<br />")
          : bad.id === "login"
            ? text.slowSignIn
            : "",
    };
  }
  if (services.length === 0 || services.some(({ state }) => state === "unknown"))
    return {
      tone: "unknown",
      title: text.unknown,
      sub: last === 0 ? "" : text.lastCheck(moment(last, now, locale)),
      advice: text.retry,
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
<link rel="stylesheet" href="/footer.css" />
<link rel="stylesheet" href="/status.css" />
<script nonce="${nonce}" src="/status.js"></script>
</head>
<body id="top" class="health">
  <header class="health-header">
    <div class="health-identity">
      <a class="site-header-brand" href="${websiteUrl(locale)}" aria-label="Bottega"><span class="bottega-wordmark"></span></a>
      <span class="health-label">${text.label}</span>
    </div>
    <a class="backlink" href="${websiteUrl(locale)}">${icon('<path d="M20 12H4m6.5-6.5L4 12l6.5 6.5"/>', 16)}${text.back}</a>
  </header>
  <main class="health-main">
    <div class="health-hero">
      <h1><span class="insignia" data-state="${tone}">${badges[tone]}</span><span class="head-copy">${title}</span></h1>
      ${advice && `<p class="health-copy">${advice}</p>`}
      ${sub && `<p class="check-time">${sub}</p>`}
    </div>
    ${
      status === null
        ? ""
        : `<div class="health-services" data-today="${now}" data-ok="${text.states.ok}" data-down="${text.states.down}" data-slow="${text.states.slow}" data-unknown="${text.states.unknown}">
      ${status.services.map((service) => serviceRow(service, text, locale)).join("\n")}
    </div>`
    }
    ${
      past.length === 0
        ? ""
        : `<section class="interruptions"><h2>${text.past}</h2>
      ${past.map((incident) => pastRow(incident, text, locale, now)).join("\n")}
    </section>`
    }
  </main>
  <div class="health-site">${FOOTER[locale]}</div>
</body>
</html>
`;
}
