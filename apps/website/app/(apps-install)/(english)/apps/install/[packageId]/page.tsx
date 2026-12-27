/**
 * [INPUT]: Static official packageId params, English catalog, return-page metadata, and AppInstallPageView.
 * [OUTPUT]: Statically exports /apps/install/x-reader/ with noindex, nofollow, no-referrer, and zero analytics.
 * [POS]: App-facing install handoff route excluded from sitemap, search indexing, and website analytics.
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { AppInstallPageView } from "@/components/pages/app-install-page";
import { INSTALLABLE_APP_PACKAGES, isInstallableAppPackageId } from "@/lib/apps/install-link";
import { getCatalog } from "@/lib/i18n";
import { buildReturnPageMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ packageId: string }> };

export const dynamicParams = false;
export const generateStaticParams = () =>
  INSTALLABLE_APP_PACKAGES.map((packageId) => ({ packageId }));

export const metadata = buildReturnPageMetadata(getCatalog("en").appInstall);

export default async function EnglishAppInstallPage({ params }: Props) {
  const { packageId } = await params;
  if (!isInstallableAppPackageId(packageId)) notFound();
  return <AppInstallPageView locale="en" packageId={packageId} />;
}
