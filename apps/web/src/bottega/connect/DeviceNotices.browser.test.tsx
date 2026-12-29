/**
 * [INPUT]: Two hosts, the real toast manager and a simulated manager command.
 * [OUTPUT]: Only the selected warning opens for review. Dismissing or viewing it never confirms a device.
 * [POS]: Exercises the desktop and browser UI with the shared notice store.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext } from "@effect/atom-react";
import { AuthStandardClientScopes, type AuthSessionState } from "@t3tools/contracts/auth";
import { deviceNotices } from "@t3tools/client-runtime/connect-device-notices";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { ToastProvider } from "~/components/ui/toast";
import "~/index.css";
import { DeviceNoticeToast } from "./DeviceNotices";

import { environmentSession } from "~/state/session";

const studio = EnvironmentId.make("Studio");
const office = EnvironmentId.make("Office");

it("keeps the next warning actionable after a dismissal and separates review from confirmation", async () => {
  using cleanup = new DisposableStack();
  cleanup.defer(() => {
    deviceNotices.remove(studio);
    deviceNotices.remove(office);
    localStorage.clear();
  });
  const actions: string[] = [];
  const firstAttempt = Promise.withResolvers<null>();
  const secondAttempt = Promise.withResolvers<null>();
  const failures = [firstAttempt, secondAttempt];
  await act(async () => {
    for (const environmentId of [studio, office]) {
      // The first look at a computer only remembers what it has.
      await deviceNotices.observe(
        { environmentId, label: environmentId, ownKey: null, devices: [] },
        async () => null,
      );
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
          const failure = action === "confirm" && failures.shift();
          if (failure) return failure.promise;
          return { eventId, status: action === "inspect" ? "unread" : "read", canConfirm: true };
        },
      );
    }
  });
  const AUTH_SESSION: AuthSessionState = {
    authenticated: true,
    scopes: AuthStandardClientScopes,
    auth: {
      policy: "loopback-browser",
      bootstrapMethods: ["one-time-token"],
      sessionMethods: ["browser-session-cookie"],
      sessionCookieName: "t3_session",
    },
    sessionMethod: "browser-session-cookie",
    expiresAt: DateTime.makeUnsafe("2099-01-01T00:00:00.000Z"),
  };
  const registry = AtomRegistry.make({
    initialValues: [
      [
        environmentSession.sessionStateAtom(studio),
        AsyncResult.success(AUTH_SESSION),
        { skipInitialRun: true },
      ],
    ],
  });
  cleanup.defer(() => registry.dispose());
  cleanup.defer(registry.mount(environmentSession.sessionStateAtom(studio)));
  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <DeviceNoticeToast />
      </ToastProvider>
    </RegistryContext.Provider>,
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
  const location = screen.router?.state.location.href;
  await page.getByRole("button", { name: "This is my device" }).click();
  await page.getByRole("button", { name: "View devices" }).click();
  expect(actions).toEqual(["Office read", "Studio confirm", "Studio read"]);
  const review = page.getByRole("dialog", { name: "Devices" });
  await expect.element(review.getByText("Phone signed in to Studio")).toBeVisible();
  await expect.element(review.getByText("Phone signed in to Office")).not.toBeInTheDocument();
  expect(screen.router?.state.location.href).toBe(location);
  const confirm = review.getByRole("button", { name: "This is my device" });
  for (const attempt of [firstAttempt, secondAttempt]) {
    await userEvent.keyboard("{Escape}");
    attempt.resolve(null);
    await expect.element(confirm).toBeEnabled();
    await confirm.click();
  }
  await expect.element(review.getByRole("status")).toHaveTextContent("Device confirmed");
  await review.getByRole("button", { name: "Disconnect" }).click();
  await review.getByRole("button", { name: "Cancel" }).click();
  await expect.element(review.getByRole("status")).toHaveTextContent("Device confirmed");
  await review.getByRole("button", { name: "Close" }).click();
  await expect.element(review).not.toBeInTheDocument();
});
