/**
 * [INPUT]: Depends on Lucide icon, style tool and shared UI text
 * [OUTPUT]: Provides the Spinner primitive with a localized loading-status label
 * [POS]: Base UI primitive ported from the legacy UI package.
 * [PROTOCOL]: Update this header when making changes.
 */

import { cn } from "../lib/utils";
import { useUiText } from "../../ui/i18n/translate";
import { Loader2Icon } from "lucide-react";

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  const label = useUiText("loading", "Loading");
  return (
    <Loader2Icon
      data-slot="spinner"
      role="status"
      aria-label={label}
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  );
}

export { Spinner };
