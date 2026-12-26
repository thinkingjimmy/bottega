/**
 * [INPUT]: Two hosts, the real toast manager and a simulated manager command.
 * [OUTPUT]: Dismissing one warning cannot lose the next or confirm either sign-in.
 * [POS]: Exercises the desktop and browser UI with the shared notice store.
 * [PROTOCOL]: Update this header when making changes.
 */
import { deviceNotices } from "@t3tools/client-runtime/connect-device-notices";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { ToastProvider } from "~/components/ui/toast";
import "~/index.css";
import { DeviceNoticeToast, DeviceNoticeHistory } from "./DeviceNotices";

const studio = EnvironmentId.make("Studio");
const office = EnvironmentId.make("Office");

it("keeps the next warning actionable after a dismissal and separates review from confirmation", async () => {
  using cleanup = new DisposableStack();
  cleanup.defer(() => {
    deviceNotices.remove(studio);
    deviceNotices.remove(office);
  });
  const actions: string[] = [];
  await act(async () => {
    for (const environmentId of [studio, office]) {
      const time = environmentId === office ? 500 : 400;
      await deviceNotices.observe(
        {
          environmentId,
          label: environmentId,
          ownKey: null,
          devices: [
            {
              proofKeyThumbprint: "a".repeat(43),
              verificationCode: "ABCD",
              approvedAt: DateTime.makeUnsafe(time),
              client: { deviceType: "mobile", label: "Phone", signInId: "c".repeat(32) },
              notice: {
                eventId: (environmentId === office ? "1" : "2").repeat(32),
                occurredAt: time,
                verified: true,
                approved: false,
                reauthorized: false,
              },
            },
          ],
        },
        async ({ eventId, action }) => {
          if (action !== "inspect") actions.push(`${environmentId} ${action}`);
          return { eventId, status: action === "inspect" ? "unread" : "read", canConfirm: true };
        },
      );
    }
  });
  await using screen = await render(
    <ToastProvider>
      <DeviceNoticeToast />
      <DeviceNoticeHistory />
    </ToastProvider>,
  );
  await expect
    .element(page.getByRole("heading", { name: "New device signed in to Office" }))
    .toBeVisible();
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  expect(actions).toEqual(["Office read"]);
  await expect
    .element(page.getByRole("heading", { name: "New device signed in to Studio" }))
    .toBeVisible();
  await expect
    .element(page.getByRole("heading", { name: "New device signed in to Office" }))
    .not.toBeInTheDocument();
  await page.getByRole("button", { name: "View devices" }).click();
  expect(actions).toEqual(["Office read", "Studio read"]);
  await expect.poll(() => screen.router?.state.location.hash).toBe("device-sign-ins");
  await screen.getByRole("button", { name: "This is my device" }).first().click();
  expect(actions).toEqual(["Office read", "Studio read", "Office confirm"]);
});
