/**
 * [INPUT]: Selected gallery item and the host's current URL for its resource.
 * [OUTPUT]: The same item during an outage, a refreshed source on recovery, or no source on denial.
 * [POS]: Keeps open images and their copy actions bound to the same permission and route.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type AssetUrlState,
  useAssetUrlState,
  useShownImageAssetUrlState,
} from "~/assets/assetUrls";
import type { ExpandedImageItem } from "~/components/chat/ExpandedImagePreview";

export function useExpandedImageRoute(item: ExpandedImageItem | undefined) {
  const asset = item?.type === "video" || item?.edit ? undefined : item?.actionsSource?.asset;
  const live = useAssetUrlState(asset?.environmentId ?? null, asset?.resource ?? null);
  return useResolvedGalleryImage(item, live);
}

export function useResolvedGalleryImage(item: ExpandedImageItem | undefined, live: AssetUrlState) {
  const asset = item?.actionsSource?.asset;
  const shown = useShownImageAssetUrlState(
    asset?.environmentId ?? null,
    asset?.resource ?? null,
    live,
  );
  if (
    !item?.actionsSource ||
    !asset ||
    item.type === "video" ||
    item.edit ||
    shown._tag === "Loading"
  )
    return item;
  const src = shown._tag === "Success" ? shown.url + (item.srcFragment ?? "") : null;
  return { ...item, src, actionsSource: { ...item.actionsSource, src } };
}
