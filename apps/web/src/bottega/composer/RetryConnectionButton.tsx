/**
 * [INPUT]: The environment's supervisor state from connection/catalog's environmentCatalog.stateAtom, and the ui Button and Spinner.
 * [OUTPUT]: Provides RetryConnectionButton.
 * [POS]: apps/web/src/bottega/composer's retry action for a machine that is not connected. The composer's reconnecting and offline notice, the Bottega Connect list row (bottega/connect/SavedEnvironmentDiagnosis), and the Settings diagnosis panel (ConnectionDiagnosisPanel) all render it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { AVAILABLE_CONNECTION_STATE } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react";
import { useState } from "react";

import { Button, type ButtonSize, type ButtonVariant } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { environmentCatalog } from "~/connection/catalog";

/**
 * Retry now, or Reconnect for an offline machine. While an attempt runs, whether the user's or a
 * scheduled one, the button shows a spinner and "Retrying…" so a click visibly does something.
 * Attempts that only wait for the host to approve this device repeat on their own and show none.
 */
export function RetryConnectionButton({
  environmentId,
  label,
  onRetry,
  size = "xs",
  variant = "ghost",
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly onRetry: () => Promise<unknown>;
  readonly size?: ButtonSize;
  readonly variant?: ButtonVariant;
}) {
  const gt = useGT();
  const [pending, setPending] = useState(false);
  const state = AsyncResult.getOrElse(
    useAtomValue(environmentCatalog.stateAtom(environmentId)),
    () => AVAILABLE_CONNECTION_STATE,
  );
  const retrying =
    pending || (state.phase === "connecting" && state.lastFailure?.reason !== "approval-pending");
  return (
    <Button
      size={size}
      variant={variant}
      disabled={retrying}
      onClick={async () => {
        setPending(true);
        await onRetry();
        setPending(false);
      }}
    >
      {retrying ? (
        <>
          <Spinner aria-hidden />
          {gt("Retrying…")}
        </>
      ) : (
        label
      )}
    </Button>
  );
}
