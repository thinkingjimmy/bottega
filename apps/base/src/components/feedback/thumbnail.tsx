/**
 * [INPUT]: A Base attachment and renewable file access from the App SDK.
 * [OUTPUT]: A lazy thumbnail with loading, failure, and renewed access states.
 * [POS]: Shares image rendering between gallery records and Kanban covers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useState, useSyncExternalStore } from "react";
import { ImageOff } from "lucide-react";
import type { Attachment } from "../../core/model/base-values";
import { sdk } from "../../data/sdk";
import { useBaseText } from "../../ui/i18n/translate";
import { ImageShimmer } from "./image-shimmer";

const subscribeToFileAccess = (onChange: () => void) => sdk.on("fileaccesschange", onChange);

export function Thumbnail({ image }: { image: Attachment | undefined }) {
  const t = useBaseText();
  const signedUrl = useSyncExternalStore(subscribeToFileAccess, () =>
    image ? sdk.files.url(image.id) : undefined,
  );
  const [loaded, setLoaded] = useState<{ url: string; state: "ready" | "failed" }>();
  const url = loaded?.state === "ready" ? loaded.url : signedUrl;
  const state = loaded?.url === url ? loaded?.state : "loading";
  return (
    <div className="thumbnail">
      {image && url && state !== "failed" ? (
        <>
          {state === "loading" ? (
            <ImageShimmer label={t("loadingImage")} className="thumbnail-wait" />
          ) : null}
          <img
            key={url}
            src={url}
            alt={image.name}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded({ url, state: "ready" })}
            onError={() => setLoaded({ url, state: "failed" })}
          />
        </>
      ) : (
        <span className="thumbnail-empty">
          <ImageOff size={21} aria-hidden />
          {t("noImage")}
        </span>
      )}
    </div>
  );
}
