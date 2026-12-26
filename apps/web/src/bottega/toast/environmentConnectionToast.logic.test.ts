/**
 * [INPUT]: Foreground and background hosts at different stages of recovery.
 * [OUTPUT]: Checks that the only global notices concern the device and account.
 * [POS]: Connection toast policy, independent of focus and the transport retry clock.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";
import { deviceConnectionNotice } from "./environmentConnectionToast.logic";

it("leaves background recovery, failure and approval to their own surfaces", () => {
  const hosts = [
    {
      entry: { enabled: true },
      connection: { phase: "reconnecting" as const, error: "Interrupted" },
    },
    { entry: { enabled: true }, connection: { phase: "error" as const, error: "Refused" } },
    { entry: { enabled: true }, connection: { awaitingApproval: true as const } },
    { entry: { enabled: false }, connection: { signInMissing: true as const } },
  ];
  expect(deviceConnectionNotice("online", hosts)).toBeNull();
  const pending = { entry: { enabled: true }, connection: { signInMissing: true as const } };
  expect(deviceConnectionNotice("online", [...hosts, pending, pending])).toBe("sign-in");
  expect(deviceConnectionNotice("offline", [...hosts, pending])).toBe("offline");
  expect(deviceConnectionNotice("unknown", [])).toBeNull();
});
