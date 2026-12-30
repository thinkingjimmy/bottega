/**
 * [INPUT]: The Worker's server-rendered times, service history and website footer.
 * [OUTPUT]: Local timestamps, daily status inspection, language menu dismissal and appearance.
 * [POS]: Progressive enhancement on the status origin. No network access is required.
 * [PROTOCOL]: Update this header when making changes.
 */

const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: dark)");
const key = "bottega-theme";
let choice = "auto";
try {
  const stored = localStorage.getItem(key);
  if (stored === "light" || stored === "dark") choice = stored;
} catch {
  // The page also works without persistent storage.
}

function applyTheme() {
  const theme = choice === "auto" ? (system.matches ? "dark" : "light") : choice;
  root.dataset.theme = theme;
  for (const button of document.querySelectorAll(".site-theme-option")) {
    const active = button.value === choice;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
}

// Apply the reader's preference before the body is painted.
applyTheme();
system.addEventListener("change", applyTheme);

function preferences() {
  const group = document.querySelector(".site-theme-segmented");
  for (const button of group.querySelectorAll("button")) {
    button.addEventListener("click", () => {
      choice = button.value;
      applyTheme();
      try {
        localStorage.setItem(key, choice);
      } catch {
        // The current page keeps the selection.
      }
    });
  }
  applyTheme();
  group.hidden = false;

  const menus = [
    document.querySelector(".language-menu"),
    document.querySelector(".nav-menu"),
  ].filter(Boolean);
  const closeOutside = (event) => {
    for (const menu of menus) {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    }
  };
  document.addEventListener("pointerdown", closeOutside);
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    for (const menu of menus) {
      if (menu.open) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    }
  });

  const header = document.querySelector(".site-header");
  if (header) {
    const syncScroll = () => {
      header.dataset.scrolled = window.scrollY > 8 ? "true" : "false";
    };
    syncScroll();
    window.addEventListener("scroll", syncScroll, { passive: true });
  }
}

function localTimes() {
  const date = { month: "short", day: "numeric" };
  const time = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
  const formats = {
    date: new Intl.DateTimeFormat(root.lang, date),
    time: new Intl.DateTimeFormat(root.lang, time),
    datetime: new Intl.DateTimeFormat(root.lang, { ...date, ...time }),
  };
  for (const entry of document.querySelectorAll("time")) {
    entry.textContent = formats[entry.dataset.format].format(new Date(entry.dateTime));
  }
}

// The history buckets in D1 are UTC days. Localizing their boundaries would move an
// interruption into another day without the per-minute readings needed to do that.
const dayFormat = new Intl.DateTimeFormat(root.lang, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function inspectDays(timeline) {
  const info = timeline.closest(".health-services").dataset;
  const days = [...timeline.querySelectorAll(".bars i")];
  const input = timeline.querySelector("input");
  const reading = timeline.querySelector(".reading");
  const last = days.length - 1;
  let picked;

  function select(index, show = true) {
    const bar = days[index];
    const date = dayFormat.format(Number(info.today) - (last - index) * 86400000) + " UTC";
    const label = info[bar.classList[0]];
    const state = bar.dataset.duration ? label + " · " + bar.dataset.duration : label;
    input.valueAsNumber = index;
    input.setAttribute("aria-valuetext", date + " · " + state);
    if (!show) return;
    picked?.classList.remove("picked");
    picked = bar;
    bar.classList.add("picked");
    timeline.dataset.picking = "true";
    reading.querySelector("b").textContent = date;
    reading.querySelector("span").textContent = state;
    reading.hidden = false;
    const center = bar.offsetLeft + bar.offsetWidth / 2;
    const half = reading.offsetWidth / 2 + 1;
    reading.style.left = Math.max(half, Math.min(center, timeline.clientWidth - half)) + "px";
  }

  function clear() {
    picked?.classList.remove("picked");
    picked = null;
    delete timeline.dataset.picking;
    reading.hidden = true;
  }

  function fit() {
    const first = days.findIndex((day) => day.offsetWidth > 0);
    input.min = String(first);
    select(Math.max(first, input.valueAsNumber), !reading.hidden);
  }

  function point(event) {
    const { left, width } = timeline.getBoundingClientRect();
    const first = Number(input.min);
    const position = Math.floor(((event.clientX - left) / width) * (days.length - first));
    select(Math.max(first, Math.min(last, first + position)));
  }
  input.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse" || event.buttons) point(event);
  });
  input.addEventListener("pointerdown", point);
  input.addEventListener("pointercancel", clear);
  // A touch on the native slider does not always focus it, so blur alone is insufficient.
  document.addEventListener("pointerdown", (event) => {
    if (picked && !timeline.contains(event.target)) clear();
  });
  input.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") clear();
  });
  input.addEventListener("input", () => select(input.valueAsNumber));
  input.addEventListener("focus", () => select(input.valueAsNumber));
  input.addEventListener("blur", clear);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") clear();
  });
  fit();
  input.hidden = false;
  new ResizeObserver(fit).observe(timeline);
}

document.addEventListener("DOMContentLoaded", () => {
  localTimes();
  preferences();
  for (const timeline of document.querySelectorAll(".timeline")) inspectDays(timeline);
});
