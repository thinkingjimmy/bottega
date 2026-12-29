/**
 * [INPUT]: The injected Bottega SDK, React, and Base's stylesheet and catalogs.
 * [OUTPUT]: The static Base entry document.
 * [POS]: Initializes the sandbox before mounting the database UI.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createRoot } from "react-dom/client";
import { warmInitialCatalog } from "./data/live";
import { sdk } from "./data/sdk";
import { BaseApp } from "./ui/BaseApp";
import { BaseLocaleProvider, baseLocale, initBaseLocale } from "./ui/i18n/translate";
import "./base.css";

const root = createRoot(document.getElementById("root")!);
if (location.pathname.startsWith("/api/bottega/base-view/")) {
  const { startBaseView } = await import("./ui/IndependentBase.tsx");
  await startBaseView(root);
} else {
  const context = await sdk.init();
  warmInitialCatalog();
  document.documentElement.lang = baseLocale(context.locale);
  await initBaseLocale(context.locale);
  root.render(
    <BaseLocaleProvider>
      <BaseApp />
    </BaseLocaleProvider>,
  );
}
