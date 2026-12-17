"use client";

/**
 * [INPUT]: Uses localized Docs & data copy and DemoData, useCarousel and usePlayWhenSeen, Story/FigureCard/Cases, StoryWindow/StoryChat, the editor screenshots, and BaseWorkspace.
 * [OUTPUT]: Exports DocsStory, whose Docs, Slides, Sheets, and Base cases switch the Chat and panel in one product window, with inline Open Artifact credit.
 * [POS]: Story 03 in the homepage Workflow section.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CSSProperties } from "react";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../../icons";
import { BaseWorkspace } from "../../../reels/base-workspace";
import { useCarousel } from "../../../reels/use-carousel";
import { usePlayWhenSeen } from "../../../reels/use-play-when-seen";
import { Cases, FigureCard, Story } from "../../story";
import { ReplyLink, StoryChat, StoryWindow } from "./story-window";

const OPEN_ARTIFACT_URL = "https://github.com/JimLiu/open-artifact";

/* Artifact titles match the Weekend Atlas sample content in the screenshots. */
const CASES = [
  { id: "docs", icon: D.fileText, artifact: "Weekend Atlas rollout", seconds: 228 },
  { id: "slides", icon: D.panelLeft, artifact: "Weekend Atlas pilot", seconds: 250 },
  { id: "sheets", icon: D.table, artifact: "Trail pilot tracker", seconds: 116 },
  { id: "base", icon: D.database, artifact: null, seconds: 72 },
] as const;

export function DocsStory({
  copy,
  demo,
  locale,
  readMore,
}: {
  copy: SiteCatalog["home"]["workflow"]["docs"];
  demo: DemoData;
  locale: Locale;
  readMore: string;
}) {
  /* Like the other case lists: advance every few seconds once seen, stop at the first pick. */
  const { frame, play } = usePlayWhenSeen();
  const { active, auto, pick } = useCarousel(CASES.length, play);
  const [beforeCredit, afterCredit] = copy.body.split("{project}");
  const items = CASES.map(({ id, icon }) => ({
    ...copy.formats[id],
    icon: <Stroke d={icon} size={15} width={1.8} />,
  }));

  return (
    <section className="ws-story" aria-label={copy.eyebrow}>
      <div ref={frame}>
        <Story
          number="03"
          eyebrow={copy.eyebrow}
          title={copy.title}
          body={
            <>
              {beforeCredit}
              <a className="artifact-credit" href={OPEN_ARTIFACT_URL}>
                Open Artifact
              </a>
              {afterCredit}
            </>
          }
          slug="base"
          locale={locale}
          readMore={readMore}
          figure={
            <FigureCard position="60% 60%" flow>
              <DocsWindow at={active} demo={demo} locale={locale} />
            </FigureCard>
          }
        >
          <Cases items={items} active={active} auto={auto} onPick={pick} />
        </Story>
      </div>
    </section>
  );
}

function DocsWindow({ at, demo, locale }: { at: number; demo: DemoData; locale: Locale }) {
  const { id, icon, artifact, seconds } = CASES[at];
  const copy = demo.copy.docs[id];
  const table = demo.copy.chrome.ledger;
  const fill = (text: string) =>
    text.replace("{table}", table).replace("{sum}", demo.ledgerLongSum);

  return (
    <StoryWindow
      chat={
        <StoryChat
          demo={demo}
          locale={locale}
          agent={id === "base" ? "codex" : "claude"}
          title={copy.chatTitle}
          request={fill(copy.request)}
          seconds={seconds}
          attachment={{ icon, label: artifact ?? table }}
        >
          <p>
            {fill(copy.reply)}
            <ReplyLink label={copy.link} />
          </p>
        </StoryChat>
      }
      panel={
        id === "base" ? (
          <BaseWorkspace active={0} demo={demo} />
        ) : (
          <div
            className="ws-shot"
            data-shot={id}
            style={
              {
                "--ws-shot-light": `url("/artifacts/${id}.webp")`,
                "--ws-shot-dark": `url("/artifacts/dark/${id}.webp")`,
              } as CSSProperties
            }
          />
        )
      }
    />
  );
}
