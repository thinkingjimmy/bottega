"use client";

/**
 * [INPUT]: Uses localized Review UI story copy and DemoData, useCarousel and usePlayWhenSeen, Story/FigureCard/Cases, and ReviewUiWindow.
 * [OUTPUT]: Exports ReviewUiStory, whose Journey, Branch, and Evidence cases switch the Review UI product window with paired light/dark preview toggling.
 * [POS]: Story 02 in the homepage Workflow section, linking to /features/review-ui/.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../../icons";
import { useCarousel } from "../../../reels/use-carousel";
import { usePlayWhenSeen } from "../../../reels/use-play-when-seen";
import { Cases, FigureCard, Story } from "../../story";
import { ReviewUiThemeToggle, ReviewUiWindow, type ReviewUiTheme } from "./review-ui-panel";

const CASES = [
  { id: "journey", icon: D.map },
  { id: "branch", icon: D.gitFork },
  { id: "evidence", icon: D.shieldCheck },
] as const;

export function ReviewUiStory({
  copy,
  demo,
  locale,
  readMore,
}: {
  copy: SiteCatalog["home"]["workflow"]["reviewUi"];
  demo: DemoData;
  locale: Locale;
  readMore: string;
}) {
  const { frame, play } = usePlayWhenSeen();
  const { active, auto, pick } = useCarousel(CASES.length, play);
  const [theme, setTheme] = useState<ReviewUiTheme>("light");
  const [beforeCommand, afterCommand] = copy.body.split("{command}");
  const items = CASES.map(({ id, icon }) => ({
    ...copy.cases[id],
    icon: <Stroke d={icon} size={15} width={1.8} />,
  }));

  return (
    <section className="ws-story" aria-label={copy.eyebrow}>
      <div ref={frame}>
        <Story
          number="02"
          eyebrow={copy.eyebrow}
          title={copy.title}
          body={
            <>
              {beforeCommand}
              <code>/review-ui</code>
              {afterCommand}
            </>
          }
          slug="review-ui"
          locale={locale}
          readMore={readMore}
          figure={
            <FigureCard position="58% 45%" flow>
              <ReviewUiWindow mode={CASES[active].id} theme={theme} demo={demo} locale={locale} />
            </FigureCard>
          }
        >
          <Cases items={items} active={active} auto={auto} onPick={pick} />
          <ReviewUiThemeToggle
            theme={theme}
            onChange={setTheme}
            label={copy.themeSwitchLabel}
            lightLabel={copy.themeLight}
            darkLabel={copy.themeDark}
          />
        </Story>
      </div>
    </section>
  );
}
