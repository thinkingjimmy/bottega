/**
 * [INPUT]: Shared homepage title objects and mobile Canvas, the download action and Weekend Atlas screens.
 * [OUTPUT]: Headline, linked project cards, mobile player and inline desktop editor.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, useState, type ReactNode } from "react";
import { ARTIFACT_BOARDS } from "@/lib/agents";
import { HeroWord, HeroDevices } from "../../hero-objects";
import { D, Stroke } from "../../icons";
import {
  ProductArtifactPanel,
  mobileCanvasQuery,
  type ArtifactLabels,
} from "../../window/product-artifact-panel";
import { Sidebar, Screen, Composer, Prompt, Logo, useGuide, ToolIcon, FileLink } from "./workspace";

export function AtlasHero({
  canvas,
  deck,
  action,
  limit,
  sentence,
  showBrief,
}: {
  canvas: ArtifactLabels;
  deck: string;
  action: ReactNode;
  limit: number;
  sentence: string;
  showBrief: () => void;
}) {
  const { copy } = useGuide();
  const { screens } = copy.ui;
  const [selected, pick] = useState(1);
  const [play, setPlay] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [open, setOpen] = useState(true);
  const [history, setHistory] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLDialogElement>(null);
  const showDesign = () => document.getElementById("design")?.scrollIntoView();
  function toggle() {
    setOpen(true);
    setZoom(false);
    setPlay(!play);
    if (!play) pick(0);
  }
  function focus(index: number) {
    setOpen(true);
    pick(index);
    setPlay(false);
    setZoom(true);
  }
  return (
    <section className="site-hero at-hero" aria-labelledby="hero-title">
      <div className="hero-intro">
        <h1 id="hero-title" className="hero-title">
          <span className="hero-title-line">
            {copy.first}
            <HeroWord word={copy.draft} />
            <a
              href="#plan"
              onClick={showBrief}
              className="at-paper"
              data-markdown-ignore="true"
              aria-label={copy.planning[0]}
            >
              <i />
              <span>
                <b />
                <i />
                <i />
                <em />
                <i />
              </span>
            </a>
          </span>{" "}
          <span className="hero-title-line hero-title-line--second">
            {copy.to}
            <HeroDevices
              active={play}
              onClick={() => {
                if (window.matchMedia(mobileCanvasQuery).matches) {
                  player.current?.showModal();
                  return;
                }
                toggle();
                stage.current?.scrollIntoView({ block: "center" });
              }}
              label={copy.play[0]}
            />
            {copy.app}
          </span>
        </h1>
        <p>
          {deck}
          <span data-markdown-ignore="true">{copy.example}</span>
        </p>
        <div className="hero-actions">{action}</div>
      </div>
      <div className="at-portrait" ref={stage} data-markdown-ignore="true">
        <a href="#plan" className="at-card at-brief" onClick={showBrief}>
          <span>
            <ToolIcon tool="docs" />
            Product spec
          </span>
          <strong>
            Offline
            <br />
            trail maps
          </strong>
          Weekend Atlas / v1.2<b>Download limits</b>Save up to five trails on this device.
          <mark>{limit} MB　 /　 Cellular data</mark>
          {sentence}
        </a>
        <a href="#launch" className="at-card at-poster">
          <i />
          <span>
            <Logo size={20} />
            Pine Loop
          </span>
        </a>
        <div className="window at-hero-window" data-open={open}>
          <div className="scene-body at-mobile-canvas">
            <div className="win-workspace">
              <ProductArtifactPanel
                open
                labels={canvas}
                playerRef={player}
                board={ARTIFACT_BOARDS[selected]}
                onPick={(board) => pick(ARTIFACT_BOARDS.indexOf(board))}
                onClose={showDesign}
                askHref="#design"
              />
            </div>
          </div>
          <Sidebar current={2} />
          <div className="at-pane at-chat">
            <div className="at-bar">
              <Logo />
              Weekend Atlas <span>/</span> {copy.ui.threads[2]}
              <a href="#plan" onClick={showBrief} className="at-last" aria-label={copy.planning[0]}>
                <Stroke d={D.fileText} />
              </a>
            </div>
            <div className="at-log">
              <Prompt>
                Build offline maps for Weekend Atlas. Let hikers save Pine Loop before they lose
                signal.
              </Prompt>
              <button
                type="button"
                className="worked"
                aria-expanded={history}
                onClick={() => setHistory(!history)}
              >
                {copy.ui.worked} <Stroke d={history ? D.chevronDown : D.chevronRight} size={13} />
              </button>
              {history && (
                <p>
                  Read Offline requirements
                  <br />
                  Updated download.ts and TrailDetail.tsx
                </p>
              )}
              <FileLink
                tool="design"
                onClick={() => {
                  setOpen(true);
                  setZoom(false);
                  setPlay(false);
                }}
              >
                Weekend Atlas · {copy.ui.appScreens}
              </FileLink>
              <p>I connected the bookmark to offline storage.</p>
              <ul>
                {screens.map((name, i) => (
                  <li key={name}>
                    <button className="at-link" type="button" onClick={() => focus(i)}>
                      ↗ {name}
                    </button>{" "}
                    {
                      [
                        "Choose Pine Loop from nearby trails.",
                        "Tap the bookmark to save the map.",
                        "Open the route without a signal.",
                      ][i]
                    }
                  </li>
                ))}
              </ul>
              <p>
                <a className="at-link" href="#develop">
                  {copy.ui.tryBookmark}
                </a>
              </p>
            </div>
            <Composer onClick={showDesign} />
          </div>
          {open && (
            <div className="at-hero-editor">
              <div className="at-hero-tab">
                <span>
                  <Stroke d={D.layoutTemplate} size={13} /> Weekend Atlas · {copy.ui.appScreens}
                </span>
                <Stroke d={D.plus} size={13} />
                <button
                  type="button"
                  aria-label={copy.ui.zoomCanvas}
                  onClick={() => setZoom(!zoom)}
                >
                  <Stroke d={D.maximize} size={13} />
                </button>
                <button
                  type="button"
                  aria-label={copy.ui.closeCanvas}
                  onClick={() => setOpen(false)}
                >
                  <Stroke d={D.panelRight} size={15} />
                </button>
              </div>
              <div className="at-pane">
                <div className="at-bar">
                  <strong>Weekend Atlas · {copy.ui.appScreens}</strong>
                  <Stroke d={D.chevronDown} size={10} />
                  <span className="at-last">
                    <Stroke d={D.history} size={13} />
                    <Stroke d={D.messageCircle} size={13} />
                  </span>
                  <a href="#design" className="at-ask">
                    <Stroke d={D.message} size={15} />
                    {copy.ui.ask}
                  </a>
                  <button
                    type="button"
                    aria-label={copy.ui.resetCanvas}
                    onClick={() => {
                      pick(1);
                      setZoom(false);
                      setPlay(false);
                    }}
                  >
                    <Stroke d={D.refreshCw} size={13} />
                  </button>
                </div>
                <div className="at-canvas">
                  <div className="at-floating">
                    <span>
                      Page {selected + 1}
                      <Stroke d={D.chevronDown} size={10} />
                    </span>
                    <span>
                      <button
                        type="button"
                        aria-label={copy.play[0]}
                        aria-pressed={play}
                        onClick={toggle}
                      >
                        <Stroke d={play ? D.stop : D.play} size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setZoom(!zoom);
                          setPlay(false);
                        }}
                      >
                        <Stroke d={D.sliders} size={13} />
                        {zoom ? "85%" : "50%"}
                        <Stroke d={D.chevronDown} size={11} />
                      </button>
                    </span>
                  </div>
                  <div className="at-screens" data-zoom={zoom || play}>
                    {screens.map((name, i) => (
                      <button
                        type="button"
                        key={name}
                        aria-pressed={i === selected}
                        onClick={() => (play ? pick((selected + 1) % 3) : pick(i))}
                      >
                        <span>{name}</span>
                        <Screen index={i} hero />
                      </button>
                    ))}
                  </div>
                  {play || zoom ? (
                    <button
                      type="button"
                      className="at-palette"
                      onClick={() => pick((selected + 1) % 3)}
                    >
                      {copy.ui.next[selected]} <Stroke d={D.arrowRight} size={14} />
                    </button>
                  ) : (
                    <a className="at-palette" href="#design">
                      <Stroke d={D.mousePointer} />
                      <Stroke d={D.hand} />
                      <Stroke d={D.type} />
                      <Stroke d={D.hash} />
                      <Stroke d={D.stickyNote} />
                      {copy.ui.ask}
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
