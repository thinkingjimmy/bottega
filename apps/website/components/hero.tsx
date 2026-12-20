"use client";

/**
 * [INPUT]: Uses the shared onboarding sky, browser observers, localized copy, hero window stylesheets, product windows, and dynamically loaded AppStudioWindow.
 * [OUTPUT]: Exports the animated background and interactive product preview of the homepage hero.
 * [POS]: Owns the ambient sky and switches the showcase between All-in-one (Canvas) and Anywhere (Chat + Phone) with preserved transitions.
 * [PROTOCOL]: Update this header when making changes.
 */

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { D, Stroke } from "./icons";
import { OnboardingSky } from "./onboarding-sky";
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

export function HeroSky() {
  return <OnboardingSky appearance="auto" />;
}

export function Hero({ demo, copy }: { demo: DemoData; copy: SiteCatalog["home"]["hero"] }) {
  const [surface, setSurface] = useState<DemoSurface>("artifact");
  const [board, setBoard] = useState<ArtifactBoard | null>(null);
  const [openApp, setOpenApp] = useState<App | null>(null);
  const [lead, setLead] = useState<"app" | "artifact" | null>(null);
  const [run, setRun] = useState(0);
  const [artifactRun, setArtifactRun] = useState(0);
  const [appsGalleryReady, setAppsGalleryReady] = useState(false);
  const [previewTheme, setPreviewTheme] = useState<"light" | "dark" | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const artifactLead = lead === "artifact";
  const handleAppsGalleryReady = useCallback(() => setAppsGalleryReady(true), []);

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

  return (
    <div className="scene" data-markdown-ignore="true">
      <div
        className="scene-body"
        ref={stageRef}
        data-surface={surface}
        data-artifact-phase={surface === "artifact" ? (artifactLead ? "intro" : "open") : undefined}
        data-theme={previewTheme ?? undefined}
      >
        <ProductWindow
          chats={demo.heroChats}
          surface={surface}
          board={board}
          artifactLead={artifactLead}
          artifactSession={artifactRun}
          onSurface={show}
          renderMirror={(chat) => <ProductPhone chat={chat} demo={demo} time={copy.phoneTime} />}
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
  );
}
