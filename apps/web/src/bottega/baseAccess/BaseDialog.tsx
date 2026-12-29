/**
 * [INPUT]: A stable Space table or a filtered answer locator.
 * [OUTPUT]: In-place management and source inspection with return to the original screen.
 * [POS]: Preserves the existing project editor and the conversation behind the dialog.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { BaseViewScope, BaseTarget } from "@t3tools/contracts/bottega";
import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { IndependentBasePage } from "./IndependentBasePage";
export function BaseDialog({
  environmentId,
  target,
  tableId,
  result,
  close,
}: {
  environmentId: EnvironmentId;
  target: BaseTarget;
  tableId?: string | undefined;
  result?: BaseViewScope;
  close: () => void;
}) {
  const gt = useGT();
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogPopup className="h-[min(82dvh,48rem)] w-[min(94vw,68rem)] max-w-none overflow-hidden sm:max-w-none">
        <DialogTitle className="sr-only">{result ? gt`Base` : gt`Access permissions`}</DialogTitle>
        <IndependentBasePage
          environmentId={environmentId}
          {...target}
          tableId={tableId}
          initialPermissions={!result}
          {...(result ? { result } : {})}
          onBack={close}
          manage={close}
        />
      </DialogPopup>
    </Dialog>
  );
}
