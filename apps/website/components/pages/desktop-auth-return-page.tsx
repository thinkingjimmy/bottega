"use client";

/**
 * [INPUT]: Browser query params parsed by @t3tools/shared/bottega/desktopAuthReturn, server-assembled site chrome, shared SiteHeader/SiteFooterView, and website icons.
 * [OUTPUT]: Exports DesktopAuthChrome and DesktopAuthReturnPage — the non-modal return page for desktop OAuth callbacks aligned to the website's 1280px frame.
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
import {
  BOTTEGA_MARK_ASPECT_RATIO,
  BOTTEGA_MARK_PATH,
  BOTTEGA_MARK_VIEWBOX,
} from "@t3tools/shared/bottega/mark";
import { useEffect, useState } from "react";

import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { D, Glyph, Stroke } from "../icons";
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
  readonly signedInDescription: string;
  readonly failedTitle: string;
  readonly failedDescription: string;
  readonly openBottega: string;
  readonly returnToBottega: string;
  readonly mobilePrompt: string;
}

const COPY: Record<DesktopAuthReturnLocale, DesktopAuthCopy> = {
  en: {
    documentTitle: "Signed in · Bottega",
    signedInTitle: "Signed in — you can close this page",
    signedInDescription:
      "Your Bottega desktop app is now signed in. Click below if it didn’t come to the front.",
    failedTitle: "Sign-in didn’t finish",
    failedDescription:
      "Return to Bottega Desktop to try signing in again, then you can close this tab.",
    openBottega: "Open Bottega",
    returnToBottega: "Return to Bottega",
    mobilePrompt: "Get the Bottega mobile app to check in on agents anywhere",
  },
  "zh-CN": {
    documentTitle: "已登录 · Bottega",
    signedInTitle: "已登录，可放心关闭此页面",
    signedInDescription: "Bottega 桌面端已收到你的登录状态。若窗口未自动切回，点下方按钮即可。",
    failedTitle: "未能完成登录",
    failedDescription: "请回到 Bottega 桌面端重试登录，完成后可放心关闭此页面。",
    openBottega: "打开 Bottega",
    returnToBottega: "返回 Bottega",
    mobilePrompt: "也可以下载 Bottega 手机端，随时查看智能体进度",
  },
  ja: {
    documentTitle: "サインイン完了 · Bottega",
    signedInTitle: "サインインしました。このページは閉じて構いません",
    signedInDescription:
      "Bottega デスクトップアプリにサインイン状態が反映されました。自動で前面に表示されない場合は下のボタンをクリックしてください。",
    failedTitle: "サインインを完了できませんでした",
    failedDescription:
      "Bottega デスクトップアプリに戻って再度サインインしてください。このタブは閉じて構いません。",
    openBottega: "Bottega を開く",
    returnToBottega: "Bottega に戻る",
    mobilePrompt: "Bottega モバイルアプリで外出先からエージェントの進捗を確認できます",
  },
  fr: {
    documentTitle: "Connecté · Bottega",
    signedInTitle: "Connecté — vous pouvez fermer cette page",
    signedInDescription:
      "Votre application Bottega sur ordinateur est connectée. Cliquez ci-dessous si elle ne passe pas au premier plan.",
    failedTitle: "La connexion n’a pas abouti",
    failedDescription:
      "Revenez dans Bottega sur ordinateur pour réessayer, puis fermez cet onglet.",
    openBottega: "Ouvrir Bottega",
    returnToBottega: "Revenir à Bottega",
    mobilePrompt: "Téléchargez l’app mobile Bottega pour suivre vos agents partout",
  },
  es: {
    documentTitle: "Sesión iniciada · Bottega",
    signedInTitle: "Sesión iniciada — ya puedes cerrar esta página",
    signedInDescription:
      "Tu aplicación de escritorio Bottega ya recibió tu sesión. Haz clic abajo si no volvió al primer plano.",
    failedTitle: "No se completó el inicio de sesión",
    failedDescription:
      "Vuelve a Bottega en tu computadora para intentarlo de nuevo y luego cierra esta pestaña.",
    openBottega: "Abrir Bottega",
    returnToBottega: "Volver a Bottega",
    mobilePrompt: "Descarga la app móvil de Bottega para seguir a tus agentes en cualquier lugar",
  },
};

const ALERT_TRIANGLE_PATH =
  "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3ZM12 9v4M12 17h.01";

function BottegaMarkIcon({ height = 15 }: { height?: number }) {
  const width = Math.round(height * BOTTEGA_MARK_ASPECT_RATIO * 10) / 10;
  return (
    <svg
      width={width}
      height={height}
      viewBox={BOTTEGA_MARK_VIEWBOX}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d={BOTTEGA_MARK_PATH} fillRule="evenodd" />
    </svg>
  );
}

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

const DEFAULT_HANDOFF: DesktopAuthHandoff = parseDesktopAuthHandoff("");

export function DesktopAuthReturnPage({
  chromeByLocale,
}: {
  chromeByLocale: Readonly<Record<Locale, DesktopAuthChrome>>;
}) {
  const [handoff, setHandoff] = useState<DesktopAuthHandoff>(DEFAULT_HANDOFF);
  const [locale, setLocale] = useState<DesktopAuthReturnLocale>("en");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads one-time OAuth query params on mount, scrubs sensitive params from browser history, and launches the desktop handoff after first paint
  useEffect(() => {
    const parsed = parseDesktopAuthHandoff(window.location.search);
    const resolvedLocale =
      parsed.locale ??
      resolveDesktopAuthReturnLocale(
        navigator.languages?.length ? navigator.languages : [navigator.language],
      );

    setHandoff(parsed);
    setLocale(resolvedLocale);

    if (window.location.search) {
      window.history.replaceState(null, "", window.location.pathname);
    }

    if (!parsed.hasCallbackParams) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = window.requestAnimationFrame(() => {
      timer = setTimeout(() => {
        window.location.assign(parsed.callbackUrl);
      }, 120);
    });

    return () => {
      window.cancelAnimationFrame(frame);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);

  const copy = COPY[locale];
  const chrome = chromeByLocale[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = handoff.failed ? `${copy.failedTitle} · Bottega` : copy.documentTitle;
  }, [copy.documentTitle, copy.failedTitle, handoff.failed, locale]);

  return (
    <div className="auth-return-page">
      <SiteHeader locale={locale} catalog={{ nav: chrome.nav }} features={chrome.features} />

      <main className="auth-return-main">
        <section className="auth-return-content" aria-live="polite">
          <div className="auth-return-heading">
            <span
              className={
                handoff.failed
                  ? "auth-return-status-icon auth-return-status-icon--warn"
                  : "auth-return-status-icon"
              }
            >
              <Stroke
                d={handoff.failed ? ALERT_TRIANGLE_PATH : D.circleCheck}
                size={26}
                width={1.7}
              />
            </span>
            <h1 className="auth-return-title">
              {handoff.failed ? copy.failedTitle : copy.signedInTitle}
            </h1>
          </div>

          <p className="auth-return-desc">
            {handoff.failed ? copy.failedDescription : copy.signedInDescription}
          </p>

          <div className="auth-return-actions">
            <a className="auth-return-primary" href={handoff.callbackUrl}>
              <BottegaMarkIcon height={15} />
              <span>{handoff.failed ? copy.returnToBottega : copy.openBottega}</span>
            </a>
          </div>

          {!handoff.failed ? (
            <div className="auth-return-mobile">
              <p className="auth-return-mobile-copy">{copy.mobilePrompt}</p>
              <div className="auth-return-stores">
                <a
                  className="auth-return-store-btn"
                  href={BOTTEGA_IOS_APP_STORE_URL}
                  rel="noreferrer"
                  target="_blank"
                >
                  <Glyph d={D.apple} size={14} />
                  <span>App Store</span>
                </a>
                <a
                  className="auth-return-store-btn"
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
        </section>
      </main>

      <SiteFooterView
        locale={locale}
        logicalPath="/"
        copy={chrome.footer}
        onSelectLocale={setLocale}
      />
    </div>
  );
}
