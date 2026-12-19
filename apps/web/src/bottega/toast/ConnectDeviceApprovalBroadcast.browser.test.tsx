/**
 * [INPUT]: Real ToastProvider, toastManager, stackedThreadToast, connectDeviceApprovalToastDescription, and maskBroadcastText.
 * [OUTPUT]: Zero-mock browser test verifying that enabling Broadcast mode hides the verification code inside an already-open device approval toast.
 * [POS]: Browser coverage for Connect device approval toast masking in Broadcast mode.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { ToastProvider, toastManager } from "~/components/ui/toast";
import { stackedThreadToast } from "~/components/ui/toastHelpers";
import { maskBroadcastText } from "~/hooks/useBroadcastMode";
import { render } from "../../../test/render";
import { connectDeviceApprovalToastDescription } from "./connectDeviceApprovalToast";

describe("connectDeviceApprovalToastDescription Broadcast mode", () => {
  it("hides the pending verification code in an already-open approval toast when Broadcast mode turns on", async () => {
    await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

    const toastId = toastManager.add(
      stackedThreadToast({
        type: "info",
        title: "A device wants to connect to MacBook Pro",
        description: connectDeviceApprovalToastDescription("iPhone · iOS", "ABCD-1234"),
        timeout: 0,
        data: { hideCopyButton: true },
      }),
    );
    using _toast = { [Symbol.dispose]: () => toastManager.close(toastId) };

    const codeLocator = page.getByText(/ABCD-1234/);
    await expect.element(codeLocator).toBeVisible();

    const stop = maskBroadcastText(document);
    try {
      await expect.element(codeLocator).not.toBeVisible();
    } finally {
      stop?.();
    }

    await expect.element(codeLocator).toBeVisible();
  });
});
