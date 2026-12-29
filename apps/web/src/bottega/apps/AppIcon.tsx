/**
 * [INPUT]: A catalog icon name or inline PNG and its placement in the workspace.
 * [OUTPUT]: A fixed-size, decorative App icon with a local fallback if decoding fails.
 * [POS]: Shared by the App directory, installer, sidebar and open App headers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AppWindowIcon, FileTextIcon, GlobeIcon, NotebookPenIcon, WalletIcon } from "lucide-react";
import { useState } from "react";
import xLogo from "../../../../mobile/assets/apps/x.png";
import { cn } from "~/lib/utils";

const sizes = {
  small: "size-4 rounded-[4px]",
  card: "size-9 rounded-lg",
  detail: "size-12 rounded-xl",
};

function AppGlyph({ icon, className }: { icon: string | undefined; className: string }) {
  switch (icon) {
    case "globe":
      return <GlobeIcon className={className} />;
    case "notebook-pen":
      return <NotebookPenIcon className={className} />;
    case "wallet":
      return <WalletIcon className={className} />;
    case "file":
    case "file-text":
      return <FileTextIcon className={className} />;
    default:
      return <AppWindowIcon className={className} />;
  }
}

export function AppIcon({
  icon,
  size = "small",
}: {
  icon: string | undefined;
  size?: keyof typeof sizes;
}) {
  const [failed, setFailed] = useState<string>();
  const source =
    icon === "brand-x" ? xLogo : icon?.startsWith("data:image/png;base64,") ? icon : undefined;
  const showImage = source && source !== failed;
  return (
    <span
      aria-hidden
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden",
        sizes[size],
        showImage
          ? "after:absolute after:inset-0 after:rounded-[inherit] after:inset-ring after:inset-ring-foreground/10"
          : size !== "small" && "bg-muted text-muted-foreground",
      )}
    >
      {showImage ? (
        <img
          src={source}
          alt=""
          className="size-full object-contain"
          onError={() => setFailed(source)}
        />
      ) : (
        <AppGlyph icon={icon} className={size === "detail" ? "size-6" : "size-4"} />
      )}
    </span>
  );
}
