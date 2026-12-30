/**
 * [INPUT]: The status, a language and the current time.
 * [OUTPUT]: A localized status page matching the Atelier Tactile website header and ST-A2 telemetry deck, readable before browser scripts load.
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
const REPO = "https://github.com/thinkingjimmy/bottega";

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

const githubGlyph =
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 1.5C6.2 1.5 1.5 6.2 1.5 12c0 4.64 3.01 8.58 7.18 9.97.53.1.72-.23.72-.5 0-.25-.01-1.08-.01-1.96-2.92.63-3.54-1.24-3.54-1.24-.48-1.21-1.17-1.53-1.17-1.53-.95-.65.07-.64.07-.64 1.05.07 1.61 1.08 1.61 1.08.94 1.6 2.46 1.14 3.06.87.09-.68.37-1.14.67-1.4-2.33-.26-4.78-1.16-4.78-5.19 0-1.15.41-2.08 1.08-2.82-.11-.26-.47-1.33.1-2.78 0 0 .88-.28 2.89 1.08a10.04 10.04 0 0 1 5.26 0c2.01-1.36 2.89-1.08 2.89-1.08.57 1.45.21 2.52.1 2.78.67.74 1.08 1.67 1.08 2.82 0 4.04-2.46 4.92-4.8 5.18.38.33.71.97.71 1.96 0 1.41-.01 2.55-.01 2.9 0 .28.19.61.73.5A10.51 10.51 0 0 0 22.5 12c0-5.8-4.7-10.5-10.5-10.5Z"/></svg>';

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

function siteHeader(locale: Locale, text: Text): string {
  const base = websiteUrl(locale);
  const { nav } = text;
  const featureLinks = [
    { href: `${base}features/why-all-in-one/`, label: nav.allInOne },
    { href: `${base}features/remote-control/`, label: nav.remoteControl },
    { href: `${base}design-notes/`, label: nav.designNotes },
  ];
  const topLinks = [
    { href: `${base}pricing/`, label: nav.pricing },
    { href: `${base}blog/`, label: nav.blog },
    { href: `${base}changelog/`, label: nav.changelog },
  ];
  return `<header class="site-header" data-scrolled="false">
    <div class="site-header-bar">
      <div class="health-identity">
        <a class="site-header-brand" href="${base}" aria-label="Bottega"><span class="bottega-wordmark"></span></a>
        <span class="health-label">${text.label}</span>
      </div>
      <nav aria-label="${nav.menu}">
        <details class="nav-menu">
          <summary class="nav-trigger">
            <span class="nav-trigger-label">${nav.features}</span>
            <span class="nav-trigger-compact"><span class="sr-only">${nav.menu}</span>${icon('<path d="M4 7h16M4 12h16M4 17h16"/>', 18, 1.8)}</span>
            ${icon('<path d="m6 9 6 6 6-6"/>', 14, 1.8, "nav-chevron")}
          </summary>
          <div class="nav-menu-panel">
            <ul class="nav-menu-list">
              ${featureLinks.map(({ href, label }) => `<li><a href="${href}"><span>${label}</span>${icon('<path d="M5 12h14m-6-6 6 6-6 6"/>', 15, 1.8)}</a></li>`).join("")}
            </ul>
            <a class="nav-menu-compare" href="${base}compare/">
              <span>${nav.compare}</span>${icon('<path d="M5 12h14m-6-6 6 6-6 6"/>', 15, 1.8)}
            </a>
            <ul class="nav-menu-compact-links">
              ${topLinks.map(({ href, label }) => `<li><a href="${href}">${label}</a></li>`).join("")}
            </ul>
          </div>
        </details>
        ${topLinks.map(({ href, label }) => `<a class="nav-link" href="${href}">${label}</a>`).join("")}
      </nav>
      <div class="header-actions">
        <a class="header-github" href="${REPO}" rel="noreferrer" target="_blank" aria-label="GitHub">${githubGlyph}<span>GitHub</span></a>
        <a class="header-download" href="${base}#download">${nav.download}</a>
      </div>
    </div>
  </header>`;
}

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
      <h2><span class="svc-icon-wrap" aria-hidden="true">${icon(services[id], 16, 1.8, "svc-icon")}</span><span>${text.names[id]}</span></h2>
      <div class="svc-meta">
        <span class="ratio mono full">${ratio(uptime)}</span>
        <span class="ratio mono half">${ratio(shortUptime)}</span>
        <span class="svc-text" data-state="${state}">${text.states[state]}</span>
      </div>
    </div>
    <div class="timeline">
      <div class="bars" aria-hidden="true">${bars.join("")}</div>
      <input type="range" hidden aria-label="${text.names[id]} · ${text.inspect}" max="${days.length - 1}" value="${days.length - 1}" />
      <div class="reading" hidden aria-hidden="true"><b></b><span></span></div>
    </div>
    <div class="axis">
      <span class="full">${text.period(HISTORY_DAYS)}</span><span class="half">${text.period(SHORT_HISTORY_DAYS)}</span>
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
      <span class="record-date mono">${moment(startedAt, now, locale, "date")}</span>
      <span class="record-name">${name}</span>
      <span class="record-duration mono">${text.lasted(duration(endedAt - startedAt, text))}</span>
      <span class="reveal-chip" aria-hidden="true">${icon('<path d="m6 9 6 6 6-6"/>', 15, 1.9, "reveal")}</span>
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
  const list = status?.services ?? [];
  const last = Math.max(0, ...list.map(({ checkedAt }) => checkedAt ?? 0));
  // An old reading is no news: an interruption counts only while the checks run.
  const bad =
    list.find(({ state }) => state === "down") ?? list.find(({ state }) => state === "slow");
  if (bad !== undefined && (bad.state === "down" || bad.state === "slow")) {
    const incident: Incident | undefined = status?.open.find(({ service }) => service === bad.id);
    const since = incident
      ? text.since(
          moment(incident.startedAt, now, locale),
          duration(now - incident.startedAt, text),
        )
      : "";
    const remoteWorks = list.some(({ id, state }) => id === "remote" && state === "ok");
    const adviceFor = (id: ServiceStatus["id"]) =>
      id === "login" && !remoteWorks ? text.loginOnly : text.advice[id];
    const others = list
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
  if (list.length === 0 || list.some(({ state }) => state === "unknown"))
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
  const noticeHeading = tone === "ok" ? "" : text.noticeHeading[tone];
  const deckNotice = advice
    ? `<div class="deck-notice" data-state="${tone}">
      <i class="deck-notice-dot" aria-hidden="true"></i>
      <div class="deck-notice-body">
        ${noticeHeading ? `<strong class="deck-notice-title">${noticeHeading}</strong>` : ""}
        <p class="health-copy">${advice}</p>
      </div>
    </div>`
    : "";
  const deckHead =
    status === null
      ? ""
      : `<div class="deck-head">
      <span class="deck-title"><span class="full">${text.deckTitle(HISTORY_DAYS)}</span><span class="half">${text.deckTitle(SHORT_HISTORY_DAYS)}</span></span>
      <div class="deck-legend" aria-hidden="true">
        <span><i class="swatch-ok"></i>${text.states.ok}</span>
        <span><i class="swatch-slow"></i>${text.states.slow}</span>
        <span><i class="swatch-down"></i>${text.states.down}</span>
      </div>
    </div>`;
  const hasDeck = status !== null || Boolean(advice);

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
  <div class="health-sky" aria-hidden="true"></div>
  ${siteHeader(locale, text)}
  <main class="health-main">
    <div class="health-hero">
      <h1><span class="head-copy">${title}</span><span class="insignia" data-state="${tone}">${badges[tone]}</span></h1>
      ${sub && `<p class="check-time">${sub}</p>`}
    </div>
    ${
      hasDeck
        ? `<div class="health-deck">
      ${deckNotice}
      ${deckHead}
      ${
        status === null
          ? ""
          : `<div class="health-services" data-today="${now}" data-ok="${text.states.ok}" data-down="${text.states.down}" data-slow="${text.states.slow}" data-unknown="${text.states.unknown}">
        ${status.services.map((service) => serviceRow(service, text, locale)).join("\n")}
      </div>`
      }
    </div>`
        : ""
    }
    ${
      past.length === 0
        ? ""
        : `<section class="interruptions"><h2>${text.past}</h2>
      <div class="interruptions-list">
        ${past.map((incident) => pastRow(incident, text, locale, now)).join("\n")}
      </div>
    </section>`
    }
  </main>
  <div class="health-site">${FOOTER[locale]}</div>
</body>
</html>
`;
}
