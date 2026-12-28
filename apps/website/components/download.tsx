/**
 * [INPUT]: Uses nullable release assets, the current release URL, localized download copy, Disclosure, and platform marks
 * [OUTPUT]: Exports a compact header link and a hero or release menu with installer and release links.
 * [POS]: Shared platform-aware download actions for the header, homepage introduction, and latest release.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Disclosure } from "./disclosure";
import { D, Glyph, Stroke, glyph } from "./icons";
import type { SiteCatalog } from "@/lib/i18n";
import { PLATFORMS, RELEASE_URL, downloadUrl, type PlatformId } from "@/lib/release";

const MARK: Record<PlatformId, string> = { mac: D.apple, windows: D.windows, linux: D.linux };

/**
 * Keep one primary action per detected platform so CSS never hides every action.
 * An unpublished platform opens the release notes instead of downloading another
 * platform's installer. The primary stays outside details so closing the menu
 * cannot hide it, including before hydration or when JavaScript is disabled.
 */
export function DownloadButton({
  copy,
  variant,
}: {
  copy: SiteCatalog["download"];
  variant: "nav" | "hero" | "release";
}) {
  const showPlatforms = variant !== "nav";

  return (
    <div
      className={`download download--${showPlatforms ? "hero" : "nav"}`}
      data-hover-group={showPlatforms ? "" : undefined}
    >
      {PLATFORMS.map((platform) => {
        const url = downloadUrl(platform);
        const label = showPlatforms ? (url ? copy.action[platform] : copy.viewRelease) : copy.short;
        return (
          <a
            className="download-action"
            data-for={platform}
            href={url ?? RELEASE_URL}
            aria-label={variant !== "hero" && url ? copy.action[platform] : undefined}
            key={platform}
          >
            {showPlatforms && url ? <Glyph d={MARK[platform]} size={15} /> : null}
            <span>{label}</span>
            {variant === "release" && url ? (
              <span className="download-short">{copy.short}</span>
            ) : null}
          </a>
        );
      })}
      {showPlatforms ? (
        <Disclosure className="download-menu" hover>
          <summary className="download-caret" aria-label={copy.menuLabel}>
            <Stroke d={glyph("chevronDown")} size={14} width={1.8} />
          </summary>
          <div className="download-panel">
            <ul>
              {PLATFORMS.map((platform) => {
                const url = downloadUrl(platform);
                return url ? (
                  <li key={platform}>
                    <a href={url}>
                      <Glyph d={MARK[platform]} size={17} />
                      <span>{copy.platforms[platform]}</span>
                    </a>
                  </li>
                ) : null;
              })}
              <li>
                <a href={RELEASE_URL}>
                  <Stroke d={glyph("info")} size={17} />
                  <span>{copy.releaseNotes}</span>
                </a>
              </li>
            </ul>
          </div>
        </Disclosure>
      ) : null}
    </div>
  );
}
