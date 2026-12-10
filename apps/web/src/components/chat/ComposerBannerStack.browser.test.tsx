import { InfoIcon } from "lucide-react";
import { expect, it } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";
// bottega: The notices render as rows inside the composer card.
import { ComposerNoticeStrips } from "~/bottega/composer/ComposerNoticeStrips";

function notice(title: string, group?: ComposerBannerStackItem["group"]): ComposerBannerStackItem {
  return { id: title, variant: "default", icon: <InfoIcon />, title, ...(group ? { group } : {}) };
}

it("puts machine notices first, whatever order the notices arrive in", async () => {
  await using screen = await render(
    <ComposerNoticeStrips items={[notice("Branch changed"), notice("Offline", "environment")]} />,
  );

  expect(screen.container.textContent).toBe("OfflineBranch changed");
});
