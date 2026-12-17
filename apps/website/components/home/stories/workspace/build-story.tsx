"use client";

/**
 * [INPUT]: Uses localized Build apps copy and DemoData, useCarousel and usePlayWhenSeen, Story/FigureCard/Cases, StoryWindow/StoryChat, and the three build panels.
 * [OUTPUT]: Exports BuildStory, whose Canvas, Device, and Browser cases switch the Chat and panel in one product window.
 * [POS]: Story 01 in the homepage Workflow section.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../../icons";
import { useCarousel } from "../../../reels/use-carousel";
import { usePlayWhenSeen } from "../../../reels/use-play-when-seen";
import { Cases, FigureCard, Story } from "../../story";
import { BrowserPanel, CanvasPanel, DEV_URL, DevicePanel } from "./build-panels";
import { ReplyLink, StoryChat, StoryWindow } from "./story-window";

const CASES = [
  { id: "canvas", icon: D.layoutTemplate },
  { id: "device", icon: D.smartphone },
  { id: "browser", icon: D.mousePointerClick },
] as const;

type CaseId = (typeof CASES)[number]["id"];

export function BuildStory({
  copy,
  demo,
  locale,
  readMore,
}: {
  copy: SiteCatalog["home"]["workflow"]["build"];
  demo: DemoData;
  locale: Locale;
  readMore: string;
}) {
  /* Like the other case lists: advance every few seconds once seen, stop at the first pick. */
  const { frame, play } = usePlayWhenSeen();
  const { active, auto, pick } = useCarousel(CASES.length, play);
  const items = CASES.map(({ id, icon }) => ({
    ...copy.cases[id],
    icon: <Stroke d={icon} size={15} width={1.8} />,
  }));

  return (
    <section className="ws-story" aria-label={copy.eyebrow}>
      <div ref={frame}>
        <Story
          number="01"
          eyebrow={copy.eyebrow}
          title={copy.title}
          body={copy.body}
          locale={locale}
          readMore={readMore}
          figure={
            <FigureCard position="50% 40%" flow>
              <BuildWindow id={CASES[active].id} demo={demo} locale={locale} />
            </FigureCard>
          }
        >
          <Cases items={items} active={active} auto={auto} onPick={pick} />
        </Story>
      </div>
    </section>
  );
}

function BuildWindow({ id, demo, locale }: { id: CaseId; demo: DemoData; locale: Locale }) {
  const copy = demo.copy.build;
  if (id === "canvas") {
    return (
      <StoryWindow
        chat={
          <StoryChat
            demo={demo}
            locale={locale}
            agent="claude"
            title={copy.canvas.chatTitle}
            request={copy.canvas.request}
            seconds={372}
            attachment={{ icon: D.layoutTemplate, label: "Weekend Atlas · App screens" }}
          >
            <p>
              {copy.canvas.reply}
              <ReplyLink label={copy.canvas.link} />
            </p>
            <p className="artifact-feedback">{copy.canvas.feedback}</p>
          </StoryChat>
        }
        panel={<CanvasPanel demo={demo} />}
      />
    );
  }
  if (id === "device") {
    return (
      <StoryWindow
        chat={
          <StoryChat
            demo={demo}
            locale={locale}
            agent="codex"
            title={copy.device.chatTitle}
            request={copy.device.request}
            seconds={1085}
          >
            <p>{copy.device.reply}</p>
            <ul>
              {(["Trail", "Saved"] as const).map((screen, index) => (
                <li key={screen}>
                  <strong>{screen}</strong> {copy.device.fixes[index]}
                </li>
              ))}
            </ul>
          </StoryChat>
        }
        panel={<DevicePanel />}
      />
    );
  }
  const [beforeUrl, afterUrl] = copy.browser.reply.split("{url}");
  return (
    <StoryWindow
      chat={
        <StoryChat
          demo={demo}
          locale={locale}
          agent="claude"
          title={copy.browser.chatTitle}
          request={copy.browser.request}
          seconds={151}
        >
          <p>
            {beforeUrl}
            <code>{DEV_URL}</code>
            {afterUrl}
          </p>
        </StoryChat>
      }
      panel={<BrowserPanel demo={demo} />}
    />
  );
}
