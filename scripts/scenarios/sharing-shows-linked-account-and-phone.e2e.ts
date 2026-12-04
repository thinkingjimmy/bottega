/**
 * [INPUT]: An isolated host with an account link and two sessions from one Android phone.
 * [OUTPUT]: Verifies the linked account, the device count, and signing out from this computer.
 * [POS]: Web scenario for Sharing & access without a browser account session.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect } from "e2e";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import { T3_HOME } from "../e2e.config.ts";
import { run } from "./shell.ts";
import { runPromise, test, WEB } from "./t3.ts";

const accountId = "user_sharing_scenario";
const phoneFixture = (action: "seed" | "cleanup") =>
  runPromise(
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const fixture = yield* path.fromFileUrl(
        new URL("../../apps/server/integration/fixtures/sharingPhone.ts", import.meta.url),
      );
      return yield* run(yield* HostProcess.ExecutablePath, [fixture, action, T3_HOME, accountId]);
    }),
  );

test(
  "A linked computer shows its account and lists one phone once",
  WEB,
  async ({ t3, app, screen }) => {
    await t3.project("sharing");
    try {
      await phoneFixture("seed");
      await t3.open("/settings/access");
      const devices = screen.getByRole("list", "Controlling this computer");
      await expect(devices.getByText("Bottega Mobile")).toBeVisible();
      await app.screenshot("sharing");
      await expect(devices.getByText("Through account", { exact: true })).toHaveCount(1);
      const account = screen.getByText(accountId, { exact: false });
      await expect(account).toBeVisible();
      const signOut = screen.getByRole("button", "Sign out", { exact: true });
      await signOut.tap();
      const confirm = screen.getByRole("alertdialog");
      await confirm.getByRole("button", "Cancel").tap();
      await expect(account).toBeVisible();
      await signOut.tap();
      await confirm.getByRole("button", "Sign out").tap();
      await expect(account).toHaveCount(0);
      await app.open("/settings/access");
      await expect(screen.getByRole("heading", "Sharing & access")).toBeVisible();
      await expect(account).toHaveCount(0);
    } finally {
      await phoneFixture("cleanup");
    }
  },
);
