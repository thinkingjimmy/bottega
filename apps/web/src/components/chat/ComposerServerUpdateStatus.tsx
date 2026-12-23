import type { ServerUpdateState } from "@t3tools/client-runtime/state/server";
import { CircleAlertIcon } from "lucide-react";
// bottega: Use the composer icon set.
import { DownloadIcon } from "~/bottega/icons";

// Static on purpose: the title says when an update is running, and spinners repaint every frame.
export function ComposerServerUpdateIcon({
  status,
}: {
  readonly status: ServerUpdateState["status"];
}) {
  if (status === "failed") {
    return <CircleAlertIcon aria-hidden className="text-error" />;
  }
  return <DownloadIcon aria-hidden />;
}
