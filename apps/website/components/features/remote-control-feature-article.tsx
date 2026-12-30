/**
 * [INPUT]: The locale catalog, the desktop and mobile presentation, and two server-rendered illustrations.
 * [OUTPUT]: The Remote Control article with a shared June review, task notifications and a privacy disclosure.
 * [POS]: FeaturePageView provides the common header, download band and footer.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Locale, SiteCatalog } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { Railway } from "./remote-control/railway";
import { Workstation } from "./remote-control/workstation";
import { Notifications } from "./remote-control/notifications";
import { RemoteDemo } from "./remote-control/demo";

export function RemoteControlFeatureArticle({
  catalog,
  locale,
}: {
  catalog: SiteCatalog;
  locale: Locale;
}) {
  const copy = catalog.features["remote-control"];
  const { chrome } = catalog.demo;
  return (
    <main className="rc-page">
      <RemoteDemo
        copy={copy}
        chrome={chrome}
        locale={locale}
        policy={localizedPath(locale, "/privacy-policy/")}
        backdrop={<Railway />}
      >
        <section className="ride" id="away" aria-labelledby="away-title">
          <div className="words">
            <h2 className="headline" id="away-title">
              {copy.away[0]} <span className="line">{copy.away[1]}</span>
            </h2>
            <p className="lead">{copy.awayCopy}</p>
          </div>
          <Notifications copy={copy} chrome={chrome}>
            <Workstation />
          </Notifications>
        </section>
      </RemoteDemo>
    </main>
  );
}
