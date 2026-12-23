/**
 * [INPUT]: The pure onboarding model of the Connect page.
 * [OUTPUT]: Unit tests for whose computer the guide is about and the guide's first step.
 * [POS]: Regression tests for connectOnboarding.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { isViewerComputer, resolveConnectGuideFirstStep } from "./connectOnboarding.logic";

describe("isViewerComputer", () => {
  it.each([
    { name: "linked to the viewer", hostAccountId: "acct_1", viewerMatchesHost: true, is: true },
    { name: "not linked yet", hostAccountId: null, viewerMatchesHost: false, is: true },
    { name: "linked to another account", hostAccountId: "acct_2", viewerMatchesHost: false },
    { name: "hosted web, no computer", hostEnvironmentId: null, hostAccountId: null },
    { name: "app signed out", signedIn: false, hostAccountId: "acct_1" },
  ])("$name", ({ name: _name, is = false, ...overrides }) => {
    expect(
      isViewerComputer({
        hostEnvironmentId: EnvironmentId.make("host"),
        signedIn: true,
        viewerMatchesHost: false,
        ...overrides,
      }),
    ).toBe(is);
  });
});

describe("resolveConnectGuideFirstStep", () => {
  it.each([
    { remoteControlOn: true, remoteControlPending: null, step: "ready" },
    { remoteControlOn: false, remoteControlPending: null, step: "off" },
    // The account reads "on" as soon as the user asks; the step is done only when it holds.
    { remoteControlOn: true, remoteControlPending: "on", step: "turning-on" },
    { remoteControlOn: true, remoteControlPending: "switch", step: "turning-on" },
    { remoteControlOn: false, remoteControlPending: "off", step: "off" },
    // The account's plan paused the computer: the user did not turn it off.
    {
      remoteControlOn: false,
      remoteControlPaused: true,
      remoteControlPending: null,
      step: "paused",
    },
    {
      remoteControlOn: true,
      remoteControlPaused: false,
      remoteControlPending: "on",
      step: "turning-on",
    },
  ] as const)(
    "on=$remoteControlOn pending=$remoteControlPending is $step",
    ({ step, ...input }) => {
      expect(resolveConnectGuideFirstStep(input)).toBe(step);
    },
  );
});
