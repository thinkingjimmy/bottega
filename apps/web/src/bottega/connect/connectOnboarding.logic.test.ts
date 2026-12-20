/**
 * [INPUT]: The pure onboarding model of the Connect page.
 * [OUTPUT]: Unit tests for the guide's first step, the Open eligibility of a computer, and which one-time hint is due and when it stops.
 * [POS]: Regression tests for connectOnboarding.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { ConnectDeviceItem } from "./connectDevices.logic";
import {
  canOpenConnectComputer,
  EMPTY_CONNECT_ONBOARDING_HINTS_STATE,
  markConnectOnboardingHintShown,
  resolveConnectGuideFirstStep,
  resolveConnectOnboardingHint,
} from "./connectOnboarding.logic";

function makeDevice(overrides: Partial<ConnectDeviceItem> & { readonly id: string }) {
  return {
    role: "computer",
    name: overrides.id,
    icon: "laptop",
    os: null,
    version: null,
    updateVersion: null,
    status: "online",
    direction: "both",
    online: true,
    compatible: true,
    incompatibility: null,
    connectRefusal: null,
    lastSeenAt: null,
    environmentId: null,
    environment: null,
    discovered: null,
    incoming: null,
    pendingRequest: null,
    proofKeyThumbprint: null,
    relayManaged: true,
    traceId: null,
    controllerOnly: false,
    remoteControl: "unknown",
    incomingBlocked: false,
    ...overrides,
  } satisfies ConnectDeviceItem as ConnectDeviceItem;
}

function makeComputer(
  id: string,
  overrides?: Partial<ConnectDeviceItem> & {
    readonly phase?: string;
    readonly scratchWorkspaceRoot?: string | null;
  },
) {
  const { phase = "connected", scratchWorkspaceRoot = "/home/scratch", ...rest } = overrides ?? {};
  return makeDevice({
    id,
    name: "MacBook Pro",
    environmentId: EnvironmentId.make(id),
    environment: {
      environmentId: EnvironmentId.make(id),
      connection: { phase },
      serverConfig: scratchWorkspaceRoot === null ? {} : { scratchWorkspaceRoot },
    } as never,
    remoteControl: "on",
    ...rest,
  });
}

const iphone = makeDevice({ id: "iphone", role: "phone", name: "iPhone", direction: "incoming" });
const ipad = makeDevice({ id: "ipad", role: "tablet", name: "iPad", direction: "incoming" });

describe("resolveConnectGuideFirstStep", () => {
  it.each([
    { remoteControlOn: true, remoteControlPending: null, controllerOnly: false, step: "ready" },
    { remoteControlOn: false, remoteControlPending: null, controllerOnly: false, step: "off" },
    // The account reads "on" as soon as the user asks; the step is done only when it holds.
    {
      remoteControlOn: true,
      remoteControlPending: "on",
      controllerOnly: false,
      step: "turning-on",
    },
    { remoteControlOn: false, remoteControlPending: "off", controllerOnly: false, step: "off" },
    // A controller-only computer cannot be used from a phone, even with a link that reads on.
    { remoteControlOn: true, remoteControlPending: null, controllerOnly: true, step: "off" },
  ] as const)(
    "on=$remoteControlOn pending=$remoteControlPending controllerOnly=$controllerOnly is $step",
    ({ step, ...input }) => {
      expect(resolveConnectGuideFirstStep(input)).toBe(step);
    },
  );
});

describe("canOpenConnectComputer", () => {
  it("needs a live, compatible connection to a computer that can start without a project", () => {
    expect(canOpenConnectComputer(makeComputer("mbp"))).toBe(true);
    expect(canOpenConnectComputer(makeComputer("mbp", { role: "server" }))).toBe(true);

    expect(canOpenConnectComputer(makeComputer("mbp", { phase: "reconnecting" }))).toBe(false);
    expect(canOpenConnectComputer(makeComputer("mbp", { compatible: false }))).toBe(false);
    // An older server offers no place to start without a project.
    expect(canOpenConnectComputer(makeComputer("mbp", { scratchWorkspaceRoot: null }))).toBe(false);
    // Listed on the account, but this client holds no connection to it.
    expect(canOpenConnectComputer(makeComputer("mbp", { environment: null }))).toBe(false);
    expect(canOpenConnectComputer(iphone)).toBe(false);
  });
});

describe("resolveConnectOnboardingHint", () => {
  const base = {
    accountId: "acct_1",
    remoteControlOn: true,
    peers: [iphone],
    shown: EMPTY_CONNECT_ONBOARDING_HINTS_STATE,
  };

  it("announces the first connected phone or tablet while this computer's remote control is on", () => {
    expect(resolveConnectOnboardingHint(base)).toEqual({
      kind: "device-connected",
      deviceId: "iphone",
      deviceName: "iPhone",
      deviceRole: "phone",
    });
    expect(resolveConnectOnboardingHint({ ...base, peers: [makeComputer("mbp"), ipad] })).toEqual({
      kind: "device-connected",
      deviceId: "ipad",
      deviceName: "iPad",
      deviceRole: "tablet",
    });

    // A phone that is not connected right now is not "connected".
    expect(
      resolveConnectOnboardingHint({
        ...base,
        peers: [{ ...iphone, status: "offline", online: false }],
      }),
    ).toBeNull();
    // Another computer alone is not the phone the guide asked for.
    expect(resolveConnectOnboardingHint({ ...base, peers: [makeComputer("mbp")] })).toBeNull();
    expect(resolveConnectOnboardingHint({ ...base, accountId: null })).toBeNull();
  });

  it("tells a computer with remote control off that it can use another computer of the account", () => {
    const second = { ...base, remoteControlOn: false, peers: [iphone, makeComputer("mbp")] };
    expect(resolveConnectOnboardingHint(second)).toEqual({
      kind: "second-computer",
      computerId: "mbp",
      computerName: "MacBook Pro",
    });

    // The other computer must have remote control on and be reachable from here.
    expect(
      resolveConnectOnboardingHint({
        ...second,
        peers: [makeComputer("mbp", { remoteControl: "off" })],
      }),
    ).toBeNull();
    expect(
      resolveConnectOnboardingHint({
        ...second,
        peers: [makeComputer("mbp", { phase: "connecting" })],
      }),
    ).toBeNull();
    // While this computer's remote control is on, another computer needs no announcement.
    expect(
      resolveConnectOnboardingHint({ ...second, remoteControlOn: true, peers: [second.peers[1]!] }),
    ).toBeNull();
  });

  it("shows each hint once for an account and keeps the two hints and other accounts apart", () => {
    const afterDevice = markConnectOnboardingHintShown(
      EMPTY_CONNECT_ONBOARDING_HINTS_STATE,
      "acct_1",
      "device-connected",
    );
    expect(resolveConnectOnboardingHint({ ...base, shown: afterDevice })).toBeNull();
    expect(
      resolveConnectOnboardingHint({ ...base, accountId: "acct_2", shown: afterDevice })?.kind,
    ).toBe("device-connected");

    const second = { ...base, remoteControlOn: false, peers: [makeComputer("mbp")] };
    expect(resolveConnectOnboardingHint({ ...second, shown: afterDevice })?.kind).toBe(
      "second-computer",
    );
    const afterBoth = markConnectOnboardingHintShown(afterDevice, "acct_1", "second-computer");
    expect(resolveConnectOnboardingHint({ ...second, shown: afterBoth })).toBeNull();
    // Marking twice keeps one entry, so the stored record does not grow with visits.
    expect(markConnectOnboardingHintShown(afterBoth, "acct_1", "second-computer")).toBe(afterBoth);
  });
});
