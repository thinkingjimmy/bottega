/**
 * [INPUT]: A split Base view and the document's signed asset access.
 * [OUTPUT]: Chart and map loaders with a recoverable download state.
 * [POS]: Used by Workbench for views that are loaded on demand.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState, type ComponentType } from "react";
import { Button } from "../components/controls/button";
import { Spinner } from "../components/feedback/spinner";
import { useResource } from "../data/live";
import { sdk } from "../data/sdk";
import { useBaseText } from "./i18n/translate";

type ViewModule<Props> = { default: ComponentType<Props> };

function viewLoader<Props>(
  filename: string,
  initialImport: () => Promise<ViewModule<Props>>,
): () => Promise<ViewModule<Props>> {
  let cached: Promise<ViewModule<Props>> | undefined;
  let retry = 0;
  return () =>
    (cached ??= sdk.assets
      .renew()
      .then(() => {
        if (!retry) return initialImport();
        // A fresh URL lets the browser fetch an entry whose previous import failed.
        const url = new URL(filename, import.meta.url);
        url.searchParams.set("retry", String(retry));
        return import(/* @vite-ignore */ url.href) as Promise<ViewModule<Props>>;
      })
      .catch((error: unknown) => {
        cached = undefined;
        retry += 1;
        throw error;
      }));
}

export const loadChartView = viewLoader("./ChartView.js", () => import("./views/ChartView"));
export const loadMapView = viewLoader("./MapView.js", () => import("./views/MapView"));

export function DeferredView<Props extends object>({
  kind,
  load,
  props,
}: {
  kind: "chart" | "map";
  load: () => Promise<ViewModule<Props>>;
  props: Props;
}) {
  const t = useBaseText();
  const [attempt, setAttempt] = useState(0);
  const result = useResource(kind, attempt, load);
  if (result?.revision !== attempt) {
    return (
      <p className="empty" role="status">
        <Spinner />
        {t(kind === "map" ? "loadingMap" : "loading")}
      </p>
    );
  }
  if (!result.data) {
    return (
      <div className="feedback error">
        <p role="alert">{t("viewLoadFailed")}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => setAttempt(attempt + 1)}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  const View = result.data.default;
  return <View {...props} />;
}
