/**
 * [INPUT]: Launch input table scope fields and AppThreadOrigin values.
 * [OUTPUT]: Server-trusted Base side-chat origin stamping and predicate helpers for inherited ws.ts and Orchestrator.ts.
 * [POS]: Isolates Base third-column thread origin logic in Bottega's server directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AppId, BOTTEGA_BASE_APP_ID, type AppThreadOrigin } from "@t3tools/contracts/bottega";

export function baseSideChatOrigin(input: {
  readonly baseTable?: string | undefined;
  readonly baseTableId?: string | undefined;
}): { readonly origin: AppThreadOrigin } | Record<never, never> {
  if (input.baseTable === undefined && input.baseTableId === undefined) {
    return {};
  }
  return {
    origin: {
      kind: "app" as const,
      appId: AppId.make(BOTTEGA_BASE_APP_ID),
      ...(input.baseTable === undefined ? {} : { baseTable: input.baseTable }),
      ...(input.baseTableId === undefined ? {} : { baseTableId: input.baseTableId }),
    },
  };
}

export function isBaseTableOrigin(origin: AppThreadOrigin | null | undefined): boolean {
  return (
    origin?.kind === "app" &&
    origin.appId === BOTTEGA_BASE_APP_ID &&
    (origin.baseTable !== undefined || origin.baseTableId !== undefined)
  );
}
