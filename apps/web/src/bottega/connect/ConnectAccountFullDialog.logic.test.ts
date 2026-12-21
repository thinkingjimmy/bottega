/**
 * [INPUT]: Relay listings of an account's computers, the discovery's reading of each, and the relay's refusals of a link.
 * [OUTPUT]: Checks which refusals mean a full account, which computers the "switch to this computer" dialog offers and which one starts chosen.
 * [POS]: Unit tests for ConnectAccountFullDialog.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import { RelayPlanExpiredError, RelayPlanFullError } from "@t3tools/contracts";
import {
  RelayEnvironmentLinkLimitExceededError,
  type RelayClientEnvironmentRecord,
} from "@t3tools/contracts/relay";
import { expect, it } from "vite-plus/test";

import {
  accountFullChoices,
  accountFullLimit,
  resolveAccountFullChoice,
} from "./ConnectAccountFullDialog.logic";

const id = (value: string) => EnvironmentId.make(value);

const computer = (
  environmentId: string,
  label: string,
  providerKind: "cloudflare_tunnel" | "manual",
): RelayClientEnvironmentRecord => ({
  environmentId: id(environmentId),
  label,
  endpoint: {
    httpBaseUrl: `https://${environmentId}.example.test`,
    wsBaseUrl: `wss://${environmentId}.example.test`,
    providerKind,
  },
  linkedAt: "2026-08-25T12:00:00.000Z",
});

const listed = [
  computer("studio", "Studio Mac", "cloudflare_tunnel"),
  computer("here", "This MacBook", "manual"),
  computer("office", "Office PC", "cloudflare_tunnel"),
  computer("old", "Old laptop", "manual"),
  computer("mini", "Mac mini", "cloudflare_tunnel"),
];

it("offers the account's other computers that have remote control on", () => {
  const readings: Record<string, string> = { studio: "online", office: "offline" };
  const choices = accountFullChoices({
    listed,
    availability: (environmentId) => readings[environmentId],
    thisEnvironmentId: id("here"),
  });
  // A computer that is off holds no place, and this computer cannot replace itself. A computer
  // the relay has not reached is offered as offline; one it has not checked yet is not.
  expect(choices).toEqual([
    { environmentId: "studio", name: "Studio Mac", offline: false },
    { environmentId: "office", name: "Office PC", offline: true },
    { environmentId: "mini", name: "Mac mini", offline: false },
  ]);
});

it("does not offer this computer when its own swap already reads as on", () => {
  const choices = accountFullChoices({
    listed: [computer("here", "This MacBook", "cloudflare_tunnel"), listed[0]!],
    availability: () => "online",
    thisEnvironmentId: id("here"),
  });
  expect(choices.map((choice) => choice.environmentId)).toEqual(["studio"]);
});

it("starts with the only computer chosen, and with none when there are several", () => {
  const [studio, office] = accountFullChoices({
    listed,
    availability: () => "online",
    thisEnvironmentId: id("here"),
  });
  expect(resolveAccountFullChoice([studio!], null)).toBe("studio");
  expect(resolveAccountFullChoice([studio!, office!], null)).toBeNull();
  expect(resolveAccountFullChoice([studio!, office!], id("office"))).toBe("office");
  // The chosen computer was turned off elsewhere while the dialog was open.
  expect(resolveAccountFullChoice([studio!, office!], id("mini"))).toBeNull();
  expect(resolveAccountFullChoice([studio!], id("office"))).toBe("studio");
  expect(resolveAccountFullChoice([], id("office"))).toBeNull();
});

it("reads a full account from the tunnel limit and from a full plan, and from nothing else", () => {
  const traceId = "trace-1";
  expect(
    accountFullLimit(
      new RelayEnvironmentLinkLimitExceededError({
        code: "environment_link_limit_exceeded",
        maxTunnels: 3,
        traceId,
      }),
    ),
  ).toBe(3);
  // With billing on the relay refuses with the plan, and the same offer must open.
  expect(
    accountFullLimit(
      new RelayPlanFullError({
        code: "plan_full",
        limit: 1,
        computersOn: [{ environmentId: id("studio"), name: "Studio Mac" }],
        traceId,
      }),
    ),
  ).toBe(1);
  // A plan that has ended has no place to switch to.
  expect(
    accountFullLimit(new RelayPlanExpiredError({ code: "plan_expired", expiredAt: null, traceId })),
  ).toBeNull();
  expect(accountFullLimit(undefined)).toBeNull();
});
