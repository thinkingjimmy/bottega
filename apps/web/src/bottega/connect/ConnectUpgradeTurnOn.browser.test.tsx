/**
 * [INPUT]: useConnectUpgradeTurnOnWatch over a stored intent and a plan reading that the test flips to Pro.
 * [OUTPUT]: Browser tests: when the account reads Pro with a newer version, the one turn-on request is made once; no intent, a computer already on, or the version the user saw make no request.
 * [POS]: Component browser test for the watch of ConnectUpgradeTurnOn.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import type { ConnectPlan } from "@t3tools/client-runtime/bottega/connect-plan";
import { EnvironmentId } from "@t3tools/contracts";
import { useEffect, useState } from "react";
import { expect, it, vi } from "vite-plus/test";

import { act, fakeTimers, render } from "../../../test/render";
import { useConnectUpgradeTurnOnWatch } from "./ConnectUpgradeTurnOn";
import { writeUpgradeTurnOnIntent } from "./upgradeTurnOn.logic";

const HERE = EnvironmentId.make("here");
const NOW = Date.UTC(2026, 11, 20, 10);

const proPlan = (version: number): ConnectPlan => ({
  billing: "on",
  status: "paid",
  plan: "pro",
  limit: 3,
  trialEndsAt: null,
  validUntil: "2027-12-20T10:00:00.000Z",
  expiredAt: null,
  version,
  computersOn: [],
  offers: [],
});

const holder: {
  turnOn: () => Promise<boolean>;
  setPlan: (plan: ConnectPlan | null) => void;
} = {
  turnOn: () => Promise.resolve(true),
  setPlan: () => {},
};

function Flip() {
  const [plan, setPlan] = useState<ConnectPlan | null>(null);
  useEffect(() => {
    holder.setPlan = setPlan;
  }, [setPlan]);
  useConnectUpgradeTurnOnWatch({
    accountId: "account-1",
    thisEnvironmentId: HERE,
    plan,
    computerOn: false,
    controllerOnly: false,
    turnOn: holder.turnOn,
  });
  return <div data-testid="watched">{plan?.version ?? "none"}</div>;
}

function Fixed(props: { readonly computerOn?: boolean }) {
  useConnectUpgradeTurnOnWatch({
    accountId: "account-1",
    thisEnvironmentId: HERE,
    plan: proPlan(4),
    computerOn: props.computerOn ?? false,
    controllerOnly: false,
    turnOn: holder.turnOn,
  });
  return <div data-testid="watched">4</div>;
}

const storeIntent = () =>
  writeUpgradeTurnOnIntent({
    accountId: "account-1",
    environmentId: HERE as string,
    planVersion: 3,
    at: NOW - 5 * 60_000,
  });

it("the account reads Pro with a newer version: one turn-on request, once", async () => {
  fakeTimers({ now: NOW, shouldAdvanceTime: true });
  storeIntent();
  const spy = vi.fn(() => Promise.resolve(true));
  holder.turnOn = spy;
  await using screen = await render(<Flip />);
  await expect.element(screen.getByTestId("watched")).toHaveTextContent("none");
  expect(spy).not.toHaveBeenCalled();

  await act(async () => holder.setPlan(proPlan(4)));
  await expect.element(screen.getByTestId("watched")).toHaveTextContent("4");
  expect(spy).toHaveBeenCalledTimes(1);

  // The answer the turn-on caused re-runs the effect; the intent is used once.
  await act(async () => holder.setPlan(proPlan(4)));
  expect(spy).toHaveBeenCalledTimes(1);
});

it("no intent stored: no request when the plan reads Pro", async () => {
  fakeTimers({ now: NOW, shouldAdvanceTime: true });
  writeUpgradeTurnOnIntent(null);
  const spy = vi.fn(() => Promise.resolve(true));
  holder.turnOn = spy;
  await using screen = await render(<Fixed />);
  await expect.element(screen.getByTestId("watched")).toHaveTextContent("4");
  expect(spy).not.toHaveBeenCalled();
});

it("the computer is already on: the intent is dropped without a request", async () => {
  fakeTimers({ now: NOW, shouldAdvanceTime: true });
  storeIntent();
  const spy = vi.fn(() => Promise.resolve(true));
  holder.turnOn = spy;
  await using screen = await render(<Fixed computerOn />);
  await expect.element(screen.getByTestId("watched")).toHaveTextContent("4");
  expect(spy).not.toHaveBeenCalled();
});
