/**
 * [INPUT]: The `snippet` of an unreachable Bottega Connect check from @t3tools/contracts, and useCopyToClipboard.
 * [OUTPUT]: Provides ReachabilitySnippet, the copyable fix text (such as proxy rules) under a failed reachability check.
 * [POS]: apps/web/src/bottega/connect's fix block; SavedEnvironmentRows shows it in Settings > Sharing & access when the host names rules to apply.
 * [PROTOCOL]: Update this header when making changes.
 */
import { msg, T, useGT } from "gt-react";

import { Button } from "~/components/ui/button";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";

export function ReachabilitySnippet({ snippet }: { readonly snippet: string }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "Bottega Connect fix",
      unavailableMessage: msg("Clipboard API is unavailable while copying the rules."),
      failureMessage: msg("Failed to copy the rules to the clipboard."),
    },
    onError: (error) =>
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not copy the rules"),
          description: error.message,
        }),
      ),
  });
  return (
    <div className="mt-2 grid justify-items-start gap-2">
      <pre className="w-full overflow-x-auto rounded-lg border border-border/60 bg-muted px-3 py-2 font-mono text-xs leading-relaxed text-foreground">
        {snippet}
      </pre>
      <Button size="xs" variant="outline" onClick={() => copyToClipboard(snippet, undefined)}>
        {isCopied ? <T>Copied</T> : <T>Copy rules</T>}
      </Button>
    </div>
  );
}
