/**
 * [INPUT]: useEnvironment from ~/state/environments, the connection diagnosis summary and panel from ~/components/settings/ConnectionDiagnosisDetails, environmentCatalog.retryNow, and RetryConnectionButton from ~/bottega/composer.
 * [OUTPUT]: Provides SavedEnvironmentDiagnosis, which hands a Bottega Connect row its failure status, Retry now button, and details panel.
 * [POS]: apps/web/src/bottega/connect's failure view for saved environments; CloudEnvironmentConnectList uses it so a failing machine shows the same diagnosis as Settings instead of one truncated error line.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { type ReactNode, useState } from "react";

import { RetryConnectionButton } from "~/bottega/composer/RetryConnectionButton";
import {
  ConnectionDiagnosisPanel,
  ConnectionDiagnosisSummary,
  useConnectionDiagnosis,
} from "~/components/settings/ConnectionDiagnosisDetails";
import { environmentCatalog } from "~/connection/catalog";
import { type EnvironmentPresentation, useEnvironment } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";

export interface SavedEnvironmentDiagnosisParts {
  readonly status: ReactNode;
  readonly action: ReactNode;
  readonly detail: ReactNode;
}

type RenderRow = (parts: SavedEnvironmentDiagnosisParts | null) => ReactNode;

/** Renders the row with diagnosis parts while the environment is failing, and with null otherwise. */
export function SavedEnvironmentDiagnosis({
  environmentId,
  children,
}: {
  readonly environmentId: EnvironmentId;
  readonly children: RenderRow;
}) {
  const environment = useEnvironment(environmentId);
  return environment ? (
    <DiagnosedEnvironment environment={environment}>{children}</DiagnosedEnvironment>
  ) : (
    children(null)
  );
}

function DiagnosedEnvironment({
  environment,
  children,
}: {
  readonly environment: EnvironmentPresentation;
  readonly children: RenderRow;
}) {
  const gt = useGT();
  const { diagnosis, state } = useConnectionDiagnosis(environment);
  const [expanded, setExpanded] = useState(false);
  const retryNow = useAtomCommand(environmentCatalog.retryNow);
  if (diagnosis === null) return children(null);
  return children({
    status: (
      <ConnectionDiagnosisSummary
        diagnosis={diagnosis}
        retryAt={state.phase === "backoff" ? state.retryAt : null}
        attempt={state.attempt}
        expanded={expanded}
        onToggle={() => setExpanded((open) => !open)}
      />
    ),
    action: (
      <RetryConnectionButton
        environmentId={environment.environmentId}
        label={gt`Retry now`}
        size="sm"
        variant="outline"
        onRetry={() => retryNow(environment.environmentId)}
      />
    ),
    detail: expanded ? (
      <ConnectionDiagnosisPanel
        environmentId={environment.environmentId}
        hostLabel={environment.label}
        diagnosis={diagnosis}
        onRetry={null}
        onAddRoute={null}
      />
    ) : null,
  });
}
