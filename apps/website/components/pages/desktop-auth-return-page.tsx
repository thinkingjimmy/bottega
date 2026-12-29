"use client";

/**
 * [INPUT]: Browser query params parsed by @t3tools/shared/bottega/desktopAuthReturn, server-assembled site chrome, shared SiteHeader/SiteFooterView, DesktopHandoff, and website icons.
 * [OUTPUT]: Exports DesktopAuthChrome and DesktopAuthReturnPage — the localized callback page with a manual return and sign-in recovery.
 * [POS]: Client page component rendered at /auth/desktop/ after Clerk finishes external browser sign-in for Bottega Desktop.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/pages/auth-return.css";
import {
  BOTTEGA_ANDROID_PLAY_STORE_URL,
  BOTTEGA_IOS_APP_STORE_URL,
  parseDesktopAuthHandoff,
  resolveDesktopAuthReturnLocale,
  type DesktopAuthHandoff,
  type DesktopAuthReturnLocale,
} from "@t3tools/shared/bottega/desktopAuthReturn";
import { useEffect, useState } from "react";

import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { AppBadge, DesktopHandoff, OpenBottegaLink } from "../desktop-handoff";
import { D, Glyph } from "../icons";
import { SiteFooterView, type SiteFooterCopy } from "../site-footer-view";
import { SiteHeader, type SiteHeaderFeature } from "../site-header";

export interface DesktopAuthChrome {
  readonly nav: SiteCatalog["nav"];
  readonly features: readonly SiteHeaderFeature[];
  readonly footer: SiteFooterCopy;
}

interface DesktopAuthCopy {
  readonly documentTitle: string;
  readonly signedInTitle: string;
  readonly close: string;
  readonly manual: string;
  readonly opening: string;
  readonly switchApp: string;
  readonly retry: string;
  readonly failedTitle: string;
  readonly failedDescription: string;
  readonly failedClose?: string;
  readonly openBottega: string;
  readonly returnToBottega: string;
  readonly mobilePrompt: string;
}

const COPY: Record<DesktopAuthReturnLocale, DesktopAuthCopy> = {
  en: {
    documentTitle: "Signed in · Bottega",
    signedInTitle: "Signed in",
    close: "You can close this page.",
    manual: "Click below if Bottega didn’t come to the front.",
    opening: "Opening Bottega…",
    switchApp: "If Bottega didn’t open, switch to the desktop app.",
    retry: "In Bottega Desktop, choose Sign in to try again.",
    failedTitle: "Sign-in didn’t finish",
    failedDescription:
      "Return to Bottega Desktop to try signing in again, then you can close this tab.",
    openBottega: "Open Bottega",
    returnToBottega: "Return to Bottega",
    mobilePrompt: "Get the Bottega mobile app to check in on agents anywhere",
  },
  "zh-CN": {
    documentTitle: "已登录 · Bottega",
    signedInTitle: "已登录",
    close: "可放心关闭此页面。",
    manual: "若窗口未自动切回，点下方按钮即可。",
    opening: "正在打开 Bottega…",
    switchApp: "若未自动切回，请手动切换到 Bottega 桌面端。",
    retry: "请在 Bottega 桌面端选择“登录”重试。",
    failedTitle: "未能完成登录",
    failedDescription: "请回到 Bottega 桌面端重试登录，",
    failedClose: "完成后可放心关闭此页面。",
    openBottega: "打开 Bottega",
    returnToBottega: "返回 Bottega",
    mobilePrompt: "也可以下载 Bottega 手机端，随时查看智能体进度",
  },
  ja: {
    documentTitle: "サインイン完了 · Bottega",
    signedInTitle: "サインインしました",
    close: "このページは閉じて構いません。",
    manual: "自動で前面に表示されない場合は下のボタンをクリックしてください。",
    opening: "Bottega を開いています…",
    switchApp: "Bottega が開かない場合は、デスクトップアプリに切り替えてください。",
    retry: "Bottega デスクトップで「サインイン」を選び、もう一度お試しください。",
    failedTitle: "サインインを完了できませんでした",
    failedDescription: "Bottega デスクトップアプリに戻って再度サインインしてください。",
    failedClose: "このタブは閉じて構いません。",
    openBottega: "Bottega を開く",
    returnToBottega: "Bottega に戻る",
    mobilePrompt: "Bottega モバイルアプリで外出先からエージェントの進捗を確認できます",
  },
  fr: {
    documentTitle: "Connecté · Bottega",
    signedInTitle: "Connecté",
    close: "Vous pouvez fermer cette page.",
    manual: "Si Bottega ne passe pas au premier plan, cliquez ci-dessous.",
    opening: "Ouverture de Bottega…",
    switchApp: "Si Bottega ne s’ouvre pas, passez à l’application sur votre ordinateur.",
    retry: "Dans Bottega sur ordinateur, sélectionnez Se connecter pour réessayer.",
    failedTitle: "La connexion n’a pas abouti",
    failedDescription:
      "Revenez dans Bottega sur ordinateur pour réessayer, puis fermez cet onglet.",
    openBottega: "Ouvrir Bottega",
    returnToBottega: "Revenir à Bottega",
    mobilePrompt: "Téléchargez l’app mobile Bottega pour suivre vos agents partout",
  },
  es: {
    documentTitle: "Sesión iniciada · Bottega",
    signedInTitle: "Sesión iniciada",
    close: "Ya puedes cerrar esta página.",
    manual: "Si Bottega no volvió al primer plano, haz clic abajo.",
    opening: "Abriendo Bottega…",
    switchApp: "Si Bottega no se abre, cambia a la aplicación de escritorio.",
    retry: "En Bottega para escritorio, elige Iniciar sesión para volver a intentarlo.",
    failedTitle: "No se completó el inicio de sesión",
    failedDescription:
      "Vuelve a Bottega en tu computadora para intentarlo de nuevo y luego cierra esta pestaña.",
    openBottega: "Abrir Bottega",
    returnToBottega: "Volver a Bottega",
    mobilePrompt: "Descarga la app móvil de Bottega para seguir a tus agentes en cualquier lugar",
  },
};

function GooglePlayLogo({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M3.61 1.814A1.56 1.56 0 0 0 3 3.05v17.9c0 .51.24.97.61 1.24l.07.05 10.03-10.03v-.24L3.68 1.76l-.07.054Z"
      />
      <path
        fill="#34A853"
        d="m17.05 15.56-3.34-3.35v-.24l3.34-3.35.08.04 3.96 2.25c1.13.64 1.13 1.69 0 2.33l-3.96 2.25-.08.07Z"
      />
      <path
        fill="#EA4335"
        d="M17.13 15.49 13.71 12.07 3.61 22.19c.37.4.99.45 1.69.05l11.83-6.75Z"
      />
      <path fill="#FBBC05" d="M17.13 8.65 5.3 1.9c-.7-.4-1.32-.35-1.69.05l10.1 10.12 3.42-3.42Z" />
    </svg>
  );
}

export function DesktopAuthReturnPage({
  chromeByLocale,
}: {
  chromeByLocale: Readonly<Record<Locale, DesktopAuthChrome>>;
}) {
  const [handoff, setHandoff] = useState<DesktopAuthHandoff | null>(null);
  const [manual, setManual] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [selectedLocale, setLocale] = useState<DesktopAuthReturnLocale | null>(null);
  const locale = selectedLocale ?? handoff?.locale ?? "en";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read and remove the one-time OAuth query after hydration
  useEffect(() => {
    const parsed = parseDesktopAuthHandoff(window.location.search);
    const resolvedLocale =
      parsed.locale ??
      resolveDesktopAuthReturnLocale(
        navigator.languages?.length ? navigator.languages : [navigator.language],
      );

    // Strict Mode can run the effect again after the query has already been removed.
    setHandoff((first) => first ?? { ...parsed, locale: resolvedLocale });

    if (window.location.search) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (!handoff?.hasCallbackParams || attempted) return;

    const help = window.setTimeout(() => {
      if (!document.hidden && !handoff.failed) setManual(true);
    }, 2200);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = window.requestAnimationFrame(() => {
      timer = setTimeout(() => {
        window.location.assign(handoff.callbackUrl);
      }, 120);
    });

    return () => {
      window.clearTimeout(help);
      window.cancelAnimationFrame(frame);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [handoff, attempted]);

  const copy = COPY[locale];
  const chrome = chromeByLocale[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = handoff?.failed ? `${copy.failedTitle} · Bottega` : copy.documentTitle;
  }, [copy.documentTitle, copy.failedTitle, handoff?.failed, locale]);

  return (
    <>
      <SiteHeader locale={locale} catalog={{ nav: chrome.nav }} features={chrome.features} />

      <DesktopHandoff pending={!handoff}>
        {handoff && (
          <>
            <AppBadge state={handoff.failed ? "failed" : "signed-in"} />
            <h1>{handoff.failed ? copy.failedTitle : copy.signedInTitle}</h1>
            {handoff.failed ? (
              <p className="handoff-explain handoff-retry-note">
                <span>{copy.failedDescription}</span>
                {copy.failedClose && <span>{copy.failedClose}</span>}
              </p>
            ) : (
              <>
                <p className="handoff-explain handoff-close-line">{copy.close}</p>
                {manual && !attempted && <p className="handoff-manual-open">{copy.manual}</p>}
              </>
            )}
            <div className="handoff-actions">
              <OpenBottegaLink
                href={handoff.callbackUrl}
                label={handoff.failed ? copy.returnToBottega : copy.openBottega}
                opening={copy.opening}
                onAttempt={() => setAttempted(true)}
              />
            </div>
            {attempted && (
              <p className="handoff-hint handoff-active">
                {handoff.failed ? copy.retry : copy.switchApp}
              </p>
            )}
            {!handoff.failed ? (
              <div className="handoff-companion">
                <p>{copy.mobilePrompt}</p>
                <div className="handoff-stores">
                  <a
                    className="handoff-store"
                    href={BOTTEGA_IOS_APP_STORE_URL}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <Glyph d={D.apple} size={14} />
                    <span>App Store</span>
                  </a>
                  <a
                    className="handoff-store"
                    href={BOTTEGA_ANDROID_PLAY_STORE_URL}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <GooglePlayLogo size={14} />
                    <span>Google Play</span>
                  </a>
                </div>
              </div>
            ) : null}
          </>
        )}
      </DesktopHandoff>

      <SiteFooterView
        locale={locale}
        logicalPath="/"
        copy={chrome.footer}
        onSelectLocale={setLocale}
      />
    </>
  );
}
