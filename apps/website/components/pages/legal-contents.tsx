/**
 * [INPUT]: Receives section and topic anchors, localized labels and the sticky index position.
 * [OUTPUT]: Tracks the current chapter and provides a collapsible index on narrow screens.
 * [POS]: Client navigation for the static legal document.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { Disclosure } from "../disclosure";
import { D, Stroke } from "../icons";
import styles from "./legal.module.css";

type Anchor = { id: string; label: string };
type Chapter = Anchor & { topics: Anchor[] };

export function LegalContents({
  sections,
  label,
  back,
}: {
  sections: Chapter[];
  label: string;
  back: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(sections[0]);
  const [docked, setDocked] = useState(false);

  useEffect(() => {
    const index = nav.current;
    if (!index) return;
    const chapters = sections.map(({ id }) => document.getElementById(id));
    let top = 0;
    let frame = 0;
    const measure = () => {
      frame = 0;
      // The bar scrolls away with the article when the footer comes into view.
      setDocked(Math.abs(index.getBoundingClientRect().top - top) < 1);
      const atEnd =
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const current = chapters.findLastIndex(
        (chapter) => chapter && chapter.getBoundingClientRect().top <= top + 96,
      );
      setActive(atEnd ? sections[sections.length - 1] : sections[Math.max(current, 0)]);
    };
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    const resize = () => {
      top = parseFloat(getComputedStyle(index).top);
      schedule();
    };
    resize();
    index.addEventListener("toggle", revealMenu, true);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", resize);
    return () => {
      index.removeEventListener("toggle", revealMenu, true);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(frame);
    };
  }, [sections]);

  function revealMenu(event: Event) {
    // A close event can arrive after the link has already scrolled to its target.
    if (!(event.target instanceof HTMLDetailsElement) || !event.target.open) return;
    const menu = panel.current;
    if (!menu || !menu.offsetHeight) return;
    const current = menu.querySelector<HTMLElement>('[aria-current="location"]');
    if (current) menu.scrollTop = current.offsetTop - 70;
    const overflow = menu.getBoundingClientRect().bottom - window.innerHeight + 16;
    if (overflow > 0) window.scrollBy({ top: overflow, behavior: "instant" });
  }

  const directory = (
    <>
      <ol className={styles.directory}>
        {sections.map(({ id, label, topics }, i) => (
          <li key={id}>
            <a
              className={styles.position}
              href={`#${id}`}
              aria-current={id === active.id ? "location" : undefined}
            >
              <span className={styles.marker} aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span>{label}</span>
            </a>
            {id === active.id && topics.length > 0 && (
              <div className={styles.subsections}>
                {topics.map((topic) => (
                  <a className={styles.topic} key={topic.id} href={`#${topic.id}`}>
                    {topic.label}
                  </a>
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
      <a href="#top" className={styles.rise} data-start={active.id === sections[0].id || undefined}>
        <Stroke d={D.arrowUp} size={15} width={1.85} />
        {back}
      </a>
    </>
  );

  return (
    <nav ref={nav} className={styles.index} data-docked={docked || undefined} aria-label={label}>
      <div className={styles.margin}>
        <h2>{label}</h2>
        {directory}
      </div>
      <div className={styles.jump}>
        <Disclosure className={styles.chapters} navigateLinks>
          <summary
            className={styles.trigger}
            aria-label={docked ? `${label}, ${active.label}` : label}
          >
            <Stroke d={D.list} size={18} width={1.85} />
            <span>{docked ? active.label : label}</span>
            <Stroke d={D.chevronDown} size={15} width={1.85} />
          </summary>
          <div className={styles.menu} ref={panel}>
            {directory}
          </div>
        </Disclosure>
        <a href="#top" className={styles.jumpTop} title={back} aria-label={back}>
          <Stroke d={D.arrowUp} size={17} width={1.85} />
        </a>
      </div>
    </nav>
  );
}
