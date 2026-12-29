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

  useEffect(() => {
    setMode(readMode(document.documentElement.dataset.themeMode));
  }, []);

  function select(target: ThemeMode) {
    applyTheme(target, systemTheme(window.matchMedia(QUERY)));
    try {
      localStorage.setItem(KEY, target);
    } catch {
      /* Storage is optional. The current document still receives the requested mode. */
    }
    setMode(target);
  }

  return (
    <div className="site-theme-segmented" role="group" aria-label={copy.label}>
      {(["auto", "light", "dark"] as const).map((option) => (
        <button
          key={option}
          type="button"
          value={option}
          className={mode === option ? "site-theme-option is-active" : "site-theme-option"}
          aria-pressed={mode === option}
          onClick={() => select(option)}
        >
          {copy[option]}
        </button>
      ))}
    </div>
  );
}
