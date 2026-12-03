/**
 * [INPUT]: Uses localized SiteCatalog download/downloadSection copy, REPO URL, OnboardingSky, icons, and DownloadButton.
 * [OUTPUT]: Exports DownloadSection: the shared full-bleed obsidian closing band with dark dot-matrix sky, split download action, and plain GitHub link.
 * [POS]: Shared page-closing download callout positioned directly above SiteFooter.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SiteCatalog } from "@/lib/i18n";
import { REPO } from "@/lib/release";
import { DownloadButton } from "./download";
import { D, Glyph, Stroke } from "./icons";
import { OnboardingSky } from "./onboarding-sky";

export function DownloadSection({
  catalog,
}: {
  catalog: Pick<SiteCatalog, "download" | "downloadSection">;
}) {
  const copy = catalog.downloadSection;

  return (
    <section className="download-band" aria-labelledby="download-band-title">
      <OnboardingSky appearance="dark" className="download-band-sky" />
      <div className="download-band-veil" aria-hidden="true" />
      <div className="download-band-inner">
        <p className="mono download-band-eyebrow">{copy.note}</p>
        <h2 id="download-band-title">{copy.title}</h2>
        <p className="download-band-description">{copy.description}</p>
        <div className="download-band-actions">
          <DownloadButton copy={catalog.download} variant="hero" />
          <a className="download-band-github" href={REPO} rel="noreferrer" target="_blank">
            <Glyph d={D.github} size={15} />
            <span>{copy.github}</span>
            <Stroke d={D.arrowUpRight} size={13} width={1.8} />
          </a>
        </div>
      </div>
    </section>
  );
}
