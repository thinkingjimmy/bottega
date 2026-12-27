/**
 * [INPUT]: Locale, official installable packageId, localized SiteCatalog, auth-return stylesheet, and AppInstallHandoff.
 * [OUTPUT]: Exports AppInstallPageView for /apps/install/[packageId]/ across all five locales without analytics or structured data.
 * [POS]: Locale-neutral composition for the no-analytics, no-referrer App install guide route.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/pages/auth-return.css";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import type { InstallableAppPackageId } from "@/lib/apps/install-link";
import { AppInstallHandoff } from "../apps/app-install-handoff";
import { featuresFor } from "../features/catalog";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";

export function AppInstallPageView({
  locale,
  packageId,
}: {
  readonly locale: Locale;
  readonly packageId: InstallableAppPackageId;
}) {
  const catalog = getCatalog(locale);
  const logicalPath = `/apps/install/${packageId}/`;

  return (
    <div className="auth-return-page">
      <SiteHeader locale={locale} catalog={catalog} features={featuresFor(catalog)} />
      <main className="auth-return-main">
        <AppInstallHandoff
          packageId={packageId}
          copy={catalog.appInstall}
          downloadHref={localizedPath(locale, "/")}
        />
      </main>
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
