import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  createAtomCommandScheduler,
  createRuntimeCommand,
} from "@t3tools/client-runtime/state/runtime";

// bottega: the sign-in link, which joins the account and turns remote control on only when reserved.
import { linkEnvironmentAtSignIn as linkEnvironmentToCloudAtSignIn } from "../bottega/access/signInLink";
// bottega: on a full account, remote control moves from another computer to this one.
import {
  switchRemoteControlHere,
  withdrawRemoteControlSwitch as withdrawRemoteControlSwitchAtRelay,
} from "../bottega/access/switchLink";
import { connectionAtomRuntime } from "../connection/runtime";
import {
  checkCloudReachability,
  linkEnvironmentToCloud,
  readCloudLinkState,
  type CloudLinkMode,
  type CloudLinkTarget,
  syncCloudRemoteControl,
  turnOffCloudRemoteControl,
  unlinkEnvironmentFromCloud,
  updateCloudPreferences,
} from "./linkEnvironment";

const cloudLinkScheduler = createAtomCommandScheduler();
const cloudLinkConcurrency = {
  mode: "serial" as const,
  key: (input: { readonly target: CloudLinkTarget }) => input.target.environmentId,
};

export const linkEnvironment = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:link-environment",
  scheduler: cloudLinkScheduler,
  concurrency: cloudLinkConcurrency,
  execute: (input: {
    readonly target: CloudLinkTarget;
    readonly clerkToken: string;
    readonly mode?: CloudLinkMode;
  }) => linkEnvironmentToCloud(input),
});

// bottega: at sign-in the relay decides whether this computer turns remote control on.
export const linkEnvironmentAtSignIn = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:link-environment-at-sign-in",
  scheduler: cloudLinkScheduler,
  concurrency: cloudLinkConcurrency,
  execute: linkEnvironmentToCloudAtSignIn,
});

// bottega: the switch links this computer, so it runs in the same serial lane as every link.
export const switchRemoteControl = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:switch-remote-control",
  scheduler: cloudLinkScheduler,
  concurrency: cloudLinkConcurrency,
  execute: switchRemoteControlHere,
});

// bottega: a switch that this client gives up on is withdrawn at the relay.
export const withdrawRemoteControlSwitch = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:withdraw-remote-control-switch",
  execute: withdrawRemoteControlSwitchAtRelay,
});

export const unlinkEnvironment = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:unlink-environment",
  scheduler: cloudLinkScheduler,
  concurrency: cloudLinkConcurrency,
  execute: (input: { readonly target: CloudLinkTarget; readonly clerkToken: string | null }) =>
    unlinkEnvironmentFromCloud(input),
});

export const updateEnvironmentPreferences = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:update-environment-preferences",
  scheduler: cloudLinkScheduler,
  concurrency: cloudLinkConcurrency,
  execute: (input: {
    readonly target: CloudLinkTarget;
    readonly publishAgentActivity: boolean;
    readonly holdWebhooksWhileOffline?: boolean;
  }) => updateCloudPreferences(input),
});

export const checkReachability = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:check-reachability",
  execute: (input: { readonly target: CloudLinkTarget }) => checkCloudReachability(input),
});

export const readLinkState = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:read-link-state",
  execute: (input: { readonly target: CloudLinkTarget }) => readCloudLinkState(input),
});

// bottega: remote control turn-off goes to the relay first; the host sync converges this computer now.
export const turnOffRemoteControl = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:turn-off-remote-control",
  execute: (input: { readonly clerkToken: string; readonly environmentId: EnvironmentId }) =>
    turnOffCloudRemoteControl(input),
});

export const syncRemoteControl = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:cloud:sync-remote-control",
  concurrency: cloudLinkConcurrency,
  execute: (input: { readonly target: CloudLinkTarget }) => syncCloudRemoteControl(input),
});
