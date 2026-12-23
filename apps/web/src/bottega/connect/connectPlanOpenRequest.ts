/**
 * [INPUT]: A plan action a screen outside the Connect page wants opened there.
 * [OUTPUT]: requestConnectPlanOpen / takeConnectPlanOpenRequest — a one-shot hand-off, consumed when the Connect page's dialogs mount.
 * [POS]: Bottega Connect billing: how the paused composer bar's button opens the plan dialog in the same step that navigates to the Connect page.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ConnectPlanAction } from "@t3tools/client-runtime/bottega/connect-plan";

/** An interrupted navigation must not deliver the dialog to a much later visit. */
export const CONNECT_PLAN_OPEN_REQUEST_TTL_MS = 10_000;

let pending: { readonly action: ConnectPlanAction; readonly at: number } | null = null;

/** Remember the dialog to open, for the Connect page that the click navigates to. */
export function requestConnectPlanOpen(action: ConnectPlanAction): void {
  pending = { action, at: Date.now() };
}

/** The request, once. Null when there is none, or when it is older than ten seconds. */
export function takeConnectPlanOpenRequest(): ConnectPlanAction | null {
  const request = pending;
  pending = null;
  if (request === null || Date.now() - request.at > CONNECT_PLAN_OPEN_REQUEST_TTL_MS) return null;
  return request.action;
}
