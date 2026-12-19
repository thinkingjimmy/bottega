/**
 * [INPUT]: Device description, pending Connect verification code, and message resolver.
 * [OUTPUT]: Toast description node marked private for Broadcast mode.
 * [POS]: Keeps Bottega's Broadcast-mode masking for Connect device approval toasts out of inherited ConnectDeviceApprovalCoordinator.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import { mSource, msg } from "gt-react";
import type { ReactNode } from "react";

import type { MessageResolver } from "~/i18n/messages";

export function connectDeviceApprovalToastDescription(
  device: string,
  verificationCode: string,
  resolve: MessageResolver = mSource,
): ReactNode {
  return (
    <span data-broadcast-private>
      {resolve(msg`${{ device }}. Approve only if it shows code ${{ code: verificationCode }}.`)}
    </span>
  );
}
