import { ClerkProvider, getClerkInstance } from "@clerk/expo";
import { resourceCache } from "@clerk/expo/resource-cache";
import { tokenCache } from "@clerk/expo/token-cache";
import type { ReactNode } from "react";

import { cloudAccountService, deactivateCloudRelayAccount } from "./cloudAccountService";
import { resolveCloudPublicConfig, resolveRelayClerkTokenOptions } from "./publicConfig";
// bottega: Optimistically seed the last signed-in Connect account so hosts reconnect at t=0 before Clerk loads.
import {
  clearCachedCloudAccount,
  seedOptimisticCloudSession,
} from "../apps/connect/cachedCloudAccount";

const cloudConfig = resolveCloudPublicConfig();
// Build-time constant: null when this build has no cloud config.
const publishableKey = cloudConfig.relay.url ? cloudConfig.clerk.publishableKey : null;

if (publishableKey) {
  // The same native singleton ClerkProvider renders with, so the service
  // observes it for the app's lifetime without a React subscription. Clerk
  // reads the resource cache only when this creates the singleton; without
  // it, a launch load that fails offline is never retried.
  const clerk = getClerkInstance({ publishableKey, __experimental_resourceCache: resourceCache });
  // bottega: Start Connect before Clerk finishes /v1/client when a previous signed-in account is cached.
  seedOptimisticCloudSession(clerk, resolveRelayClerkTokenOptions());
  cloudAccountService.attach(clerk);
} else {
  // Without cloud config no account can ever activate, so drop anything a
  // previous build with cloud enabled left registered.
  // bottega: Clear any cached Connect account when cloud config is disabled.
  clearCachedCloudAccount();
  deactivateCloudRelayAccount();
}

export function CloudAuthProvider(props: { readonly children: ReactNode }) {
  if (!publishableKey) {
    return props.children;
  }

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      tokenCache={tokenCache}
      __experimental_resourceCache={resourceCache}
    >
      {props.children}
    </ClerkProvider>
  );
}
