/**
 * [INPUT]: ui/popover's Popover, ui/button, useCopyToClipboard, gt-react.
 * [OUTPUT]: NoticeDetails — an inline "Details" link; hover shows the full text, a click keeps it open with Copy.
 * [POS]: apps/web/src/bottega/notices' one way to show a raw error. NoticeBanner and WelcomePage's agent rows use it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { Button } from "../../components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../../components/ui/popover";

export function NoticeDetails({ text }: { readonly text: string }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={250}
        render={
          <button
            type="button"
            className="cursor-pointer rounded-sm text-foreground underline decoration-current/35 underline-offset-2 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          />
        }
      >
        {gt("Details", { $context: "link, shows the full error message" })}
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="start" width="lg" padding="compact">
        <div className="flex items-center justify-between gap-2 pb-1.5 text-xs text-muted-foreground">
          <span>{gt("Full message")}</span>
          <Button
            size="xs"
            variant="ghost-muted"
            className="-mr-2"
            onClick={() => copyToClipboard(text)}
          >
            {isCopied ? gt("Copied") : gt("Copy", { $context: "verb, copies the error message" })}
          </Button>
        </div>
        <pre className="max-h-56 overflow-auto font-mono text-2xs leading-relaxed whitespace-pre-wrap wrap-anywhere text-foreground">
          {text}
        </pre>
      </PopoverPopup>
    </Popover>
  );
}
