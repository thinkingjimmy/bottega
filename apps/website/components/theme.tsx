"use client";

/**
 * [INPUT]: Uses theme boot constants, system appearance, and localized theme labels.
 * [OUTPUT]: Exports ThemeRuntime and the footer's ThemeToggle.
 * [POS]: Owns the auto/light/dark theme mode and resolves it to the rendered <html data-theme>
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useState } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { THEME_KEY as KEY, THEME_QUERY as QUERY } from "./boot";
import { D, Stroke } from "./icons";

type Theme = "light" | "dark";
type ThemeMode = "auto" | Theme;

function readMode(value?: string): ThemeMode {
  return value === "light" || value === "dark" ? value : "auto";
}

function systemTheme(query: MediaQueryList): Theme {
  return query.matches ? "dark" : "light";
}

function applyTheme(mode: ThemeMode, system: Theme) {
  const root = document.documentElement;
  root.dataset.themeMode = mode;
  root.dataset.theme = mode === "auto" ? system : mode;
}

function nextMode(mode: ThemeMode, system: Theme): ThemeMode {
  if (mode === "auto") return system === "dark" ? "light" : "dark";
  if (mode !== system) return system;
  return "auto";
}

/** Auto mode belongs to the whole site, including pages without the visible toggle. */
export function ThemeRuntime() {
  useEffect(() => {
    const query = window.matchMedia(QUERY);
    const sync = () => {
      if (readMode(document.documentElement.dataset.themeMode) === "auto") {
        applyTheme("auto", systemTheme(query));
      }
    };

    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  return null;
}

export function ThemeToggle({ copy }: { copy: SiteCatalog["theme"] }) {
  const [mode, setMode] = useState<ThemeMode>("auto");
  const [system, setSystem] = useState<Theme>("light");

  useEffect(() => {
    const query = window.matchMedia(QUERY);
    const sync = () => setSystem(systemTheme(query));

    setMode(readMode(document.documentElement.dataset.themeMode));
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  function toggle() {
    const next = nextMode(mode, system);
    applyTheme(next, system);
    try {
      if (next === "auto") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      /* Storage is optional; the current document still receives the requested mode. */
    }
    setMode(next);
  }

  const next = nextMode(mode, system);
  const labels = { ...copy, auto: copy.auto.replace("{system}", copy[system]) };
  const label = copy.toggle.replace("{current}", labels[mode]).replace("{next}", labels[next]);
  const appearance = mode === "auto" ? system : mode;
  const icon = appearance === "dark" ? D.moon : D.sun;

  return (
    <button
      type="button"
      className="site-theme-toggle"
      data-mode={mode}
      data-next={next}
      onClick={toggle}
      aria-label={label}
      title={label}
    >
      <Stroke d={icon} size={16} width={1.8} />
    </button>
  );
}
