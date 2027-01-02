/**
 * [INPUT]: Two hosts, the real toast manager and a simulated manager command.
 * [OUTPUT]: One warning per sign-in. Only the selected one opens for review. Dismissing or viewing it never confirms a device.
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

it("shows one warning per sign-in, keeps the next one actionable and separates review from confirmation", async () => {
  using cleanup = new DisposableStack();
  cleanup.defer(() => {
    deviceNotices.remove(studio);
    deviceNotices.remove(office);
    localStorage.clear();
  });
  // This client has known both computers for a long time.
  localStorage.setItem(
    "bottega.connect.device-notices",
    JSON.stringify({ [studio]: { since: 0, logins: {} }, [office]: { since: 0, logins: {} } }),
  );
  const actions: string[] = [];
  const firstAttempt = Promise.withResolvers<null>();
  const secondAttempt = Promise.withResolvers<null>();
  const failures = [firstAttempt, secondAttempt];
  const signIn = (label: string, key: string, eventId: string, time: number) => ({
    proofKeyThumbprint: key.repeat(43),
    verificationCode: "ABCD",
    approvedAt: DateTime.makeUnsafe(time),
    client: { deviceType: "mobile" as const, label, signInId: key.repeat(32) },
    notice: {
      eventId: eventId.repeat(32),
      occurredAt: time,
      verified: true,
      approved: false,
      reauthorized: false,
    },
  });
  const arrivals = {
    [studio]: [signIn("Phone", "a", "1", 400)],
    [office]: [signIn("Phone", "a", "2", 300), signIn("Tablet", "b", "3", 500)],
  };
  await act(async () => {
    for (const environmentId of [studio, office]) {
      await deviceNotices.observe(
        {
          environmentId,
          label: environmentId,
          ownKey: null,
          devices: arrivals[environmentId]!,
        },
        async ({ eventId, action }) => {
          if (action !== "inspect") actions.push(`${environmentId} ${action}`);
          const failure = environmentId === studio && action === "confirm" && failures.shift();
          if (failure) return failure.promise;
          if (environmentId === office && action === "confirm") return null;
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
  const warning = (device: string) =>
    page.getByRole("heading", { name: `${device} signed in to your account` });
  await expect.element(warning("Tablet")).toBeVisible();
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  expect(actions).toEqual(["Office read"]);
  await expect.element(warning("Phone")).toBeVisible();
  await expect.element(page.getByText(/^Can use 2 computers/u)).toBeVisible();
  await expect.element(warning("Tablet")).not.toBeInTheDocument();
  const location = screen.router?.state.location.href;
  await page.getByRole("button", { name: "This is my device" }).click();
  await page.getByRole("button", { name: "View devices" }).click();
  expect(actions.toSorted()).toEqual([
    "Office confirm",
    "Office read",
    "Office read",
    "Studio confirm",
    "Studio read",
  ]);
  const dialog = page.getByRole("dialog", { name: "Devices" });
  await expect.element(dialog.getByText("Phone signed in to Office")).toBeVisible();
  await expect.element(dialog.getByText("Tablet signed in to Office")).not.toBeInTheDocument();
  expect(screen.router?.state.location.href).toBe(location);
  const review = dialog.getByRole("listitem").first();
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
  expect(dialog.getByRole("status").all()).toHaveLength(2);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
});
