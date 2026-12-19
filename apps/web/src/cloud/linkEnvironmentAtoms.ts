import { type EnvironmentId } from "@t3tools/contracts";
import {
  createAtomCommandScheduler,
  createRuntimeCommand,
} from "@t3tools/client-runtime/state/runtime";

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
