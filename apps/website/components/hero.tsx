"use client";

/**
 * [INPUT]: Uses browser observers, localized hero copy, HeroWord, HeroDevices, server-rendered CTA actions, product windows, and dynamically loaded AppStudioWindow.
 * [OUTPUT]: Exports HeroShowcase composing the Atelier Tactile homepage hero with inline interactive code/product objects and live All-in-one / Anywhere preview.
 * [POS]: Owns homepage hero interactivity, synchronizing headline micro-objects with the desktop Canvas and mobile Connect stage.
 * [PROTOCOL]: Update this header when making changes.
 */

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { HeroDevices, HeroWord } from "./hero-objects";
import { D, Stroke } from "./icons";
import { ProductPhone } from "./window/product-phone";
import { ProductWindow } from "./window/product-window";
import type { App, ArtifactBoard, DemoData, DemoSurface } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";

const AppStudioWindow = dynamic(
  () => import("./window/product-apps").then((mod) => mod.AppStudioWindow),
  { ssr: false },
);

// Let the Apps card's press cue finish before opening the App window.
const APP_LEAD_OPEN = 1150;
// Natural logical width of the desktop Hero stage; scaled down proportionally on narrow screens.
const HERO_STAGE_WIDTH = 1240;

function splitCodeWord(line: string, codeWord: string): [string, string, string] {
  const index = line.indexOf(codeWord);
  if (index < 0) return [line, "", ""];
  return [line.slice(0, index), codeWord, line.slice(index + codeWord.length)];
}

export function HeroShowcase({
  demo,
  copy,
  actions,
}: {
  demo: DemoData;
  copy: SiteCatalog["home"]["hero"];
  actions: ReactNode;
}) {
  const [surface, setSurface] = useState<DemoSurface>("artifact");
  const [board, setBoard] = useState<ArtifactBoard | null>(null);
  const [openApp, setOpenApp] = useState<App | null>(null);
  const [lead, setLead] = useState<"app" | "artifact" | null>(null);
  const [run, setRun] = useState(0);
  const [artifactRun, setArtifactRun] = useState(0);
  const [appsGalleryReady, setAppsGalleryReady] = useState(false);
  const [previewTheme, setPreviewTheme] = useState<"light" | "dark" | null>(null);
  const [codeAlt, setCodeAlt] = useState(false);
  const stageFitRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const artifactLead = lead === "artifact";
  const handleAppsGalleryReady = useCallback(() => setAppsGalleryReady(true), []);

  useEffect(() => {
    const node = stageFitRef.current;
    if (!node) return;
    const apply = (width: number) => {
      if (width <= 0) return;
      node.style.setProperty("--hero-zoom", String(Math.min(1, width / HERO_STAGE_WIDTH)));
    };
    apply(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      apply(entry.contentBoxSize[0]?.inlineSize ?? node.clientWidth);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const show = (next: DemoSurface, nextBoard: ArtifactBoard | null = null) => {
    if (next === "artifact" && surface !== "artifact") setArtifactRun((at) => at + 1);
    setSurface(next);
    if (next === "artifact") setBoard(nextBoard);
    setOpenApp(null);
    setLead(next === "app" ? "app" : null);
    if (next === "app") {
      if (surface !== "app") setAppsGalleryReady(false);
      setRun((at) => at + 1);
    } else {
      setAppsGalleryReady(false);
    }
  };

  const showArtifact = () => {
    if (surface === "artifact") return;
    show("artifact");
    setLead("artifact");
  };

  const toggleSurface = () => {
    if (surface === "artifact") {
      show("chat");
    } else {
      showArtifact();
    }
  };

  const openNow = (app: App) => {
    setOpenApp(app);
    setLead(null);
  };

  useEffect(() => {
    if (lead === "artifact") {
      const stage = stageRef.current;
      const attachment = stage?.querySelector<HTMLButtonElement>(
        ".win-main button.transcript-artifact",
      );
      if (!attachment) return;
      let cancelled = false;
      void Promise.allSettled(
        attachment.getAnimations().map((animation) => animation.finished),
      ).then(() => {
        if (!cancelled && stage?.dataset.artifactPhase === "intro") attachment.click();
      });
      return () => {
        cancelled = true;
      };
    }
    if (lead !== "app" || !appsGalleryReady) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(
      () => {
        setOpenApp(demo.galleryApps[0]);
        setLead(null);
      },
      reduce ? 0 : APP_LEAD_OPEN,
    );
    return () => clearTimeout(timer);
  }, [appsGalleryReady, demo.galleryApps, lead, run]);

  const [line1Before, codeWord, line1After] = splitCodeWord(copy.title[0], copy.codeWord);
  const [line2Before, line2After] = copy.line2Split;
  const latinLine2Space = /[A-Za-z0-9\u00C0-\u024F]$/.test(line2Before);
  const isAnywhere = surface === "chat";

  return (
    <>
      <div className="hero-atelier-sky" aria-hidden="true" />
      <div className="hero-atelier-dots" aria-hidden="true" />

      <div className="hero-intro">
        <h1 id="hero-title" className="hero-title">
          <span className="hero-title-line">
            {line1Before ? <span>{line1Before}</span> : null}
            {codeWord ? <HeroWord word={codeWord} alternate={codeAlt} /> : null}
            <button
              type="button"
              className="hero-code-card"
              data-alt={codeAlt ? "true" : undefined}
              data-markdown-ignore="true"
              aria-label={copy.codeWidgetLabel}
              aria-pressed={codeAlt}
              onClick={() => setCodeAlt((alt) => !alt)}
            >
              <span className="hero-code-card-head" aria-hidden="true">
                <i className="hero-dot hero-dot--red" />
                <i className="hero-dot hero-dot--amber" />
                <i className="hero-dot hero-dot--green" />
              </span>
              <span className="hero-code-card-body" aria-hidden="true">
                {codeAlt ? (
                  <svg viewBox="0 0 62 34" fill="none">
                    <path
                      d="M9 9.5L15 14L9 18.5"
                      stroke="#34d399"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <rect x="19" y="12.5" width="16" height="3.2" rx="1.6" fill="#60a5fa" />
                    <rect x="38" y="12.5" width="12" height="3.2" rx="1.6" fill="#e4e4e7" />
                    <rect x="14" y="21.5" width="10" height="3" rx="1.5" fill="#f0884d" />
                    <rect
                      x="27"
                      y="21.5"
                      width="20"
                      height="3"
                      rx="1.5"
                      fill="rgba(255,255,255,0.34)"
                    />
                    <rect
                      className="hero-caret"
                      x="50"
                      y="20"
                      width="2.5"
                      height="6"
                      rx="1.2"
                      fill="#34d399"
                    />
                  </svg>
                ) : (
                  <svg viewBox="0 0 62 34" fill="none">
                    <rect x="4.5" y="7" width="3" height="2" rx="1" fill="rgba(255,255,255,0.28)" />
                    <rect
                      x="4.5"
                      y="16"
                      width="3"
                      height="2"
                      rx="1"
                      fill="rgba(255,255,255,0.28)"
                    />
                    <rect
                      x="4.5"
                      y="25"
                      width="3"
                      height="2"
                      rx="1"
                      fill="rgba(255,255,255,0.28)"
                    />
                    <path
                      d="M21.5 10.5L13.5 17L21.5 23.5"
                      stroke="#93c5fd"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M33.8 7.5L26.8 26.5"
                      stroke="#f0884d"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                    <path
                      d="M39.5 10.5L47.5 17L39.5 23.5"
                      stroke="#93c5fd"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <rect
                      className="hero-caret"
                      x="52.5"
                      y="10"
                      width="2.8"
                      height="14"
                      rx="1.4"
                      fill="#34d399"
                    />
                  </svg>
                )}
              </span>
            </button>
            {line1After ? <span>{line1After}</span> : null}
          </span>{" "}
          <span className="hero-title-line hero-title-line--second">
            <span>{line2Before}</span>
            {latinLine2Space ? " " : null}
            <HeroDevices label={copy.duoWidgetLabel} active={isAnywhere} onClick={toggleSurface} />
            <span>{line2After}</span>
          </span>
        </h1>
        <p className="hero-lede">{copy.description}</p>
        <div className="hero-actions">{actions}</div>
      </div>

      <div className="scene" data-markdown-ignore="true">
        <div className="scene-stage" ref={stageFitRef}>
          <div
            className="scene-body"
            ref={stageRef}
            data-surface={surface}
            data-artifact-phase={
              surface === "artifact" ? (artifactLead ? "intro" : "open") : undefined
            }
            data-theme={previewTheme ?? undefined}
          >
            <ProductWindow
              chats={demo.heroChats}
              surface={surface}
              board={board}
              artifactLead={artifactLead}
              artifactSession={artifactRun}
              onSurface={show}
              renderMirror={(chat) => (
                <ProductPhone chat={chat} demo={demo} time={copy.phoneTime} />
              )}
              onOpenApp={openNow}
              onAppsGalleryReady={handleAppsGalleryReady}
              appOpen={openApp !== null}
              appLead={lead === "app"}
              previewTheme={previewTheme}
              onPreviewThemeChange={setPreviewTheme}
              demo={demo}
            />
            {surface === "app" && openApp ? (
              <AppStudioWindow
                demo={demo}
                app={openApp}
                onClose={() => setOpenApp(null)}
                key={`${run}:${openApp.id}`}
              />
            ) : null}
          </div>
        </div>

        <div className="chip-bar">
          <button
            type="button"
            className="chip"
            onClick={showArtifact}
            aria-pressed={surface === "artifact"}
          >
            <Stroke d={D.layoutTemplate} size={15} />
            <span>{copy.artifactChip}</span>
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => show("chat")}
            aria-pressed={surface === "chat"}
          >
            <Stroke d={D.smartphone} size={15} />
            <span>{copy.chatChip}</span>
          </button>
        </div>
      </div>
    </>
  );
}
