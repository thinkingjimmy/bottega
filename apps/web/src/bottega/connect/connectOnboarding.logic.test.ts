/**
 * [INPUT]: The pure onboarding model of the Connect page.
 * [OUTPUT]: Unit tests for whose computer the guide and hints are about, the guide's first step, the Open eligibility of a computer, and which one-time hint is due, while it applies, and when it stops.
 * [POS]: Regression tests for connectOnboarding.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { ConnectDeviceItem } from "./connectDevices.logic";
import {
  canOpenConnectComputer,
  connectOnboardingHintApplies,
  EMPTY_CONNECT_ONBOARDING_HINTS_STATE,
  isViewerComputer,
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
    /** "relay" is reached through the account; "direct" is a route of this client's own. */
    readonly route?: "relay" | "direct";
  },
) {
  const {
    phase = "connected",
    scratchWorkspaceRoot = "/home/scratch",
    route = "relay",
    ...rest
  } = overrides ?? {};
  const environmentId = EnvironmentId.make(id);
  return makeDevice({
    id,
    name: "MacBook Pro",
    environmentId,
    relayManaged: route === "relay",
    environment: {
      environmentId,
      relayManaged: route === "relay",
      entry: {
        enabled: true,
        target:
          route === "relay"
            ? { _tag: "RelayConnectionTarget", environmentId, label: "MacBook Pro" }
            : {
                _tag: "BearerConnectionTarget",
                environmentId,
                connectionId: `lan-${id}`,
                label: "MacBook Pro",
              },
      },
      connection: { phase },
      serverConfig: scratchWorkspaceRoot === null ? {} : { scratchWorkspaceRoot },
    } as never,
    remoteControl: "on",
    ...rest,
  });
}

const iphone = makeDevice({ id: "iphone", role: "phone", name: "iPhone", direction: "incoming" });
const ipad = makeDevice({ id: "ipad", role: "tablet", name: "iPad", direction: "incoming" });
const NONE: ReadonlySet<string> = new Set();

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

describe("canOpenConnectComputer", () => {
  const access = { hasAccountSession: true, canOperate: true };

  it("needs permission to operate, a usable route, a live compatible connection, and a place to start without a project", () => {
    expect(canOpenConnectComputer(makeComputer("mbp"), access)).toBe(true);
    expect(canOpenConnectComputer(makeComputer("mbp", { role: "server" }), access)).toBe(true);

    // A read-only session has the same connection, but the server refuses to start a thread.
    expect(canOpenConnectComputer(makeComputer("mbp"), { ...access, canOperate: false })).toBe(
      false,
    );
    // A computer reached through the account needs the account session; a route of this
    // client's own does not.
    const signedOut = { ...access, hasAccountSession: false };
    expect(canOpenConnectComputer(makeComputer("mbp"), signedOut)).toBe(false);
    expect(canOpenConnectComputer(makeComputer("mbp", { route: "direct" }), signedOut)).toBe(true);

    // The listing says off before the old connection drops. A computer reached only through
    // the account then has no direction left; one with its own route keeps it, and the button.
    const listedOff = { remoteControl: "off", direction: "incoming" } as const;
    expect(canOpenConnectComputer(makeComputer("mbp", listedOff), access)).toBe(false);
    expect(
      canOpenConnectComputer(
        makeComputer("mbp", { route: "direct", remoteControl: "off", direction: "both" }),
        access,
      ),
    ).toBe(true);

    expect(canOpenConnectComputer(makeComputer("mbp", { phase: "reconnecting" }), access)).toBe(
      false,
    );
    expect(canOpenConnectComputer(makeComputer("mbp", { compatible: false }), access)).toBe(false);
    // An older server offers no place to start without a project.
    expect(
      canOpenConnectComputer(makeComputer("mbp", { scratchWorkspaceRoot: null }), access),
    ).toBe(false);
    // Listed on the account, but this client holds no connection to it.
    expect(canOpenConnectComputer(makeComputer("mbp", { environment: null }), access)).toBe(false);
    expect(canOpenConnectComputer(iphone, access)).toBe(false);
  });
});

describe("resolveConnectOnboardingHint", () => {
  const mbp = makeComputer("mbp");
  const base = {
    accountId: "acct_1",
    remoteControl: "on" as "on" | "off" | null,
    peers: [iphone],
    openableComputerIds: NONE,
    shown: EMPTY_CONNECT_ONBOARDING_HINTS_STATE,
  };
  const second = {
    ...base,
    remoteControl: "off" as const,
    peers: [iphone, mbp],
    openableComputerIds: new Set(["mbp"]),
  };

  it("announces the first connected phone or tablet while this computer's remote control is on", () => {
    expect(resolveConnectOnboardingHint(base)).toEqual({
      kind: "device-connected",
      deviceId: "iphone",
    });
    expect(resolveConnectOnboardingHint({ ...base, peers: [mbp, ipad] })).toEqual({
      kind: "device-connected",
      deviceId: "ipad",
    });

    // A phone that is not connected right now is not "connected".
    expect(
      resolveConnectOnboardingHint({
        ...base,
        peers: [{ ...iphone, status: "offline", online: false }],
      }),
    ).toBeNull();
    // Another computer alone is not the phone the guide asked for.
    expect(
      resolveConnectOnboardingHint({ ...second, remoteControl: "on", peers: [mbp] }),
    ).toBeNull();
  });

  it("tells a computer with remote control off that it can use another computer of the account", () => {
    expect(resolveConnectOnboardingHint(second)).toEqual({
      kind: "second-computer",
      deviceId: "mbp",
    });

    // The other computer must have remote control on and be one that can be opened from here.
    expect(
      resolveConnectOnboardingHint({ ...second, peers: [{ ...mbp, remoteControl: "off" }] }),
    ).toBeNull();
    expect(resolveConnectOnboardingHint({ ...second, openableComputerIds: NONE })).toBeNull();
  });

  // A hint is recorded once it is due. A turn-off that fails returns to on, and a link state
  // that has not loaded reads off, so neither may use up the second-computer hint.
  it("announces nothing while this computer's remote control reading is not settled", () => {
    expect(resolveConnectOnboardingHint({ ...second, remoteControl: null })).toBeNull();
    expect(resolveConnectOnboardingHint({ ...base, remoteControl: null })).toBeNull();
  });

  it("stops applying when the phone disconnects or the computer can no longer be opened", () => {
    expect(connectOnboardingHintApplies("device-connected", iphone, NONE)).toBe(true);
    expect(
      connectOnboardingHintApplies(
        "device-connected",
        { ...iphone, status: "offline", online: false },
        NONE,
      ),
    ).toBe(false);
    expect(connectOnboardingHintApplies("second-computer", mbp, new Set(["mbp"]))).toBe(true);
    expect(connectOnboardingHintApplies("second-computer", mbp, NONE)).toBe(false);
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

    expect(resolveConnectOnboardingHint({ ...second, shown: afterDevice })?.kind).toBe(
      "second-computer",
    );
    const afterBoth = markConnectOnboardingHintShown(afterDevice, "acct_1", "second-computer");
    expect(resolveConnectOnboardingHint({ ...second, shown: afterBoth })).toBeNull();
    // Marking twice keeps one entry, so the stored record does not grow with visits.
    expect(markConnectOnboardingHintShown(afterBoth, "acct_1", "second-computer")).toBe(afterBoth);
  });
});
