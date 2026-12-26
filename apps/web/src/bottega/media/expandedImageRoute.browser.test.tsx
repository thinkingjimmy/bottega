/**
 * [INPUT]: A live gallery asset and successive URL results for the same resource.
 * [OUTPUT]: Browser coverage for interruption, renewal and explicit denial in the open viewer.
 * [POS]: The gallery follows host URLs while local draft images remain unchanged.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { useResolvedGalleryImage } from "./useExpandedImageRoute";
import type { AssetUrlState } from "~/assets/assetUrls";

it("retains a displayed image, switches to its new URL and clears it after denial", async () => {
  const src = document.createElement("canvas").toDataURL();
  const asset = {
    environmentId: EnvironmentId.make("gallery-host"),
    resource: { _tag: "attachment" as const, attachmentId: "frame" },
  };
  function Gallery({ live }: { readonly live: AssetUrlState }) {
    const item = useResolvedGalleryImage(
      {
        name: "frame.png",
        src,
        actionsSource: { kind: "image", src, name: "frame.png", asset },
      },
      live,
    );
    return item?.src ? <img src={item.src} alt={item.name} /> : null;
  }
  await using screen = await render(
    <Gallery live={{ _tag: "Success", url: src, expiresAt: 100 }} />,
    { router: false },
  );
  const image = page.getByRole("img", { name: "frame.png" });
  await expect.element(image).toHaveAttribute("src", src);
  await screen.rerender(<Gallery live={{ _tag: "Loading" }} />);
  await expect.element(image).toHaveAttribute("src", src);
  await screen.rerender(
    <Gallery live={{ _tag: "Success", url: src + "#renewed", expiresAt: 200 }} />,
  );
  await expect.element(image).toHaveAttribute("src", src + "#renewed");
  await screen.rerender(<Gallery live={{ _tag: "Failure", reason: "missing-file-access" }} />);
  await expect.element(image).not.toBeInTheDocument();
});
