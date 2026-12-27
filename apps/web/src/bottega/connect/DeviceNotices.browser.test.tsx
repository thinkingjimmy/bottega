/**
 * [INPUT]: Two hosts, the real toast manager and a simulated manager command.
 * [OUTPUT]: Dismissing one warning cannot lose the next or confirm either sign-in.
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
import { page } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { ToastProvider } from "~/components/ui/toast";
import "~/index.css";
import { DeviceNoticeToast, DeviceNoticeHistory } from "./DeviceNotices";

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
        environmentSession.sessionStateAtom(office),
        AsyncResult.success(AUTH_SESSION),
        { skipInitialRun: true },
      ],
      [
        environmentSession.sessionStateAtom(studio),
        AsyncResult.success({ ...AUTH_SESSION, scopes: [] }),
        { skipInitialRun: true },
      ],
    ],
  });
  cleanup.defer(() => registry.dispose());
  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <DeviceNoticeToast />
        <DeviceNoticeHistory />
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
  await page.getByRole("button", { name: "View devices" }).click();
  expect(actions).toEqual(["Office read", "Studio read"]);
  await expect.poll(() => screen.router?.state.location.hash).toBe("device-sign-ins");
  await screen.getByRole("button", { name: "This is my device" }).first().click();
  expect(actions).toEqual(["Office read", "Studio read", "Office confirm"]);
  await expect.element(screen.getByRole("status")).toHaveTextContent("Device confirmed");
  await screen.getByRole("button", { name: "Disconnect" }).click();
  await screen.getByRole("button", { name: "Cancel" }).click();
  await expect.element(screen.getByRole("status")).toHaveTextContent("Device confirmed");
});
