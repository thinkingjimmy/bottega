/**
 * [INPUT]: The locale catalog, the desktop and mobile presentation, and server-rendered illustrations.
 * [OUTPUT]: The Remote Control article with a shared June review, A1 away notifications, and M3 dark obsidian privacy vault.
 * [POS]: FeaturePageView provides the common header, download band and footer.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Locale, SiteCatalog } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { DownloadButton } from "../download";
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
        action={<DownloadButton copy={catalog.download} variant="hero" />}
        backdrop={<Railway />}
      >
        <Notifications copy={copy} chrome={chrome}>
          <Workstation />
        </Notifications>
      </RemoteDemo>
    </main>
  );
}
