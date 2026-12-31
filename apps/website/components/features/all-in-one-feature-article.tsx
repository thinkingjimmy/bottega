"use client";

/**
 * [INPUT]: Localized guide, Canvas and download labels, example trail sizes and the shared DownloadButton.
 * [OUTPUT]: Interactive Pine Loop project tour for /features/why-all-in-one/.
 * [POS]: Connects the five workspaces without persisting demo edits or invoking an Agent.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState, type CSSProperties } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { DownloadButton } from "../download";
import { D } from "../icons";
import type { ArtifactLabels } from "../window/product-artifact-panel";
import { Analyze } from "./all-in-one/analyze";
import { Design, colors } from "./all-in-one/design";
import { Develop } from "./all-in-one/develop";
import { initialRows, total } from "@/lib/weekend-atlas";
import { AtlasHero } from "./all-in-one/hero";
import { Launch } from "./all-in-one/launch";
import { Plan } from "./all-in-one/plan";
import { Trail, Section } from "./all-in-one/trail";
import { Guide, Tabs, type TourCopy } from "./all-in-one/workspace";

export function AllInOneFeatureArticle({
  copy,
  canvas,
  deck,
  chrome,
  footer,
  download,
}: {
  copy: TourCopy;
  canvas: ArtifactLabels;
  deck: string;
  chrome: SiteCatalog["demo"]["chrome"];
  footer: SiteCatalog["demo"]["sidebarFooter"];
  download: SiteCatalog["download"];
}) {
  const [limit, setLimit] = useState(30);
  const [sentence, edit] = useState(copy.ui.defaultRule);
  const [color, paint] = useState(0);
  const [rows, setRows] = useState(initialRows);
  const [plan, setPlan] = useState(0);
  const [report, setReport] = useState(0);
  const size = total(rows[0]);
  const showBrief = () => setPlan(0);
  return (
    <Guide value={{ copy, chrome, footer }}>
      <main className="atlas" id="top" style={{ "--atlas-color": colors[color] } as CSSProperties}>
        <Trail />
        <AtlasHero
          canvas={canvas}
          deck={deck}
          action={<DownloadButton copy={download} variant="hero" />}
          limit={limit}
          sentence={sentence}
          showBrief={showBrief}
        />
        <Section
          index={0}
          aside={
            <Tabs
              variant="capsule"
              items={copy.planning}
              short={copy.tools.slice(0, 2)}
              icons={[D.fileText, D.layoutTemplate]}
              label={copy.steps[0]}
              active={plan}
              choose={setPlan}
            />
          }
        >
          <Plan
            tab={plan}
            choose={setPlan}
            limit={limit}
            setLimit={setLimit}
            sentence={sentence}
            edit={edit}
            size={size}
          />
        </Section>
        <Section index={1}>
          <Design color={color} paint={paint} />
        </Section>
        <Section index={2}>
          <Develop limit={limit} size={size} showBrief={showBrief} showSheet={() => setReport(1)} />
        </Section>
        <Section index={3}>
          <Analyze limit={limit} rows={rows} setRows={setRows} tab={report} choose={setReport} />
        </Section>
        <Section index={4}>
          <Launch />
        </Section>
      </main>
    </Guide>
  );
}
