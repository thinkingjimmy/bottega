/**
 * [INPUT]: Real @clerk/react ClerkProvider wrapping a loaded Clerk instance with FAPI session endpoints.
 * [OUTPUT]: Proves AccessAccount revokes live Clerk sessions through IsomorphicClerk's underlying Clerk client without caching.
 * [POS]: Browser regression test for Connect device Clerk session revocation via useClerk().
 * [PROTOCOL]: Update this header when making changes.
 */

import { ClerkProvider, useClerk } from "@clerk/react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { SharingAccountProvider, useSharingAccount } from "./AccessAccount";

vi.mock("~/env", () => ({ isElectron: false }));
vi.mock("~/cloud/publicConfig", () => ({
  hasCloudPublicConfig: () => true,
  resolveCloudPublicConfig: () => ({
    clerkPublishableKey: null,
    clerkJwtTemplate: null,
    relayUrl: null,
  }),
  resolveRelayClerkTokenOptions: () => ({}),
}));
vi.mock("~/cloud/managedRelayState", () => ({
  useManagedTunnelUsage: () => ({ used: 0, limit: 1 }),
  useManagedRelayEnvironments: () => ({ data: [] }),
}));
vi.mock("~/cloud/cloudLinkState", () => ({ refreshCloudLinkState: () => {} }));
vi.mock("~/cloud/useCloudLinkController", () => ({
  useCloudLinkController: () => ({
    managedTunnelActive: false,
    linkState: { data: {}, isPending: false },
    reconcileCloudState: vi.fn(async () => true),
    tunnelLimit: null,
  }),
}));
vi.mock("~/cloud/useT3ConnectTurnOn", () => ({ useT3ConnectTurnOn: () => ({ kind: "here" }) }));
vi.mock("~/components/clerk/T3ConnectAccountPages", () => ({
  useT3ConnectAccountPage: () => ({ open: null, portals: null }),
}));
vi.mock("~/state/session", () => ({ useEnvironmentScope: () => true }));

const TEST_PUBLISHABLE_KEY = "pk_test_Y2xlcmsuZXhhbXBsZS5jb20k";

it("revokes live Clerk sessions through the real @clerk/react ClerkProvider wrapper without caching", async () => {
  const activeSessionsByCall = [
    [{ id: "sess_current" }, { id: "sess_phone_1" }],
    [{ id: "sess_current" }, { id: "sess_phone_2" }],
    [{ id: "sess_current" }],
  ];
  let getCount = 0;
  const fapiRequests: Array<{ method: string; path: string; sessionId?: string | undefined }> = [];
  const fapiClient = {
    request: vi.fn(
      async (input: { method: "GET" | "POST"; path: string; sessionId?: string | undefined }) => {
        fapiRequests.push({ method: input.method, path: input.path, sessionId: input.sessionId });
        if (input.method === "GET" && input.path === "/me/sessions/active") {
          return { ok: true, status: 200, payload: activeSessionsByCall[getCount++] ?? [] };
        }
        return { ok: true, status: 200, payload: {} };
      },
    ),
  };

  const user = { id: "user_1", organizationMemberships: [] };
  const session = {
    id: "sess_current",
    status: "active",
    user,
    actor: null,
    factorVerificationAge: null,
    lastActiveToken: { jwt: { claims: { sub: "user_1" } } },
  };
  const client = {
    sessions: [session],
    activeSessions: [session],
    signedInSessions: [session],
  };
  const fakeClerkJs = {
    loaded: true,
    status: "ready",
    user,
    session,
    organization: null,
    client,
    __internal_lastEmittedResources: { user, session, organization: null, client },
    telemetry: { record: vi.fn() },
    getFapiClient: () => fapiClient,
    addListener: (listener: (resources: unknown) => void) => {
      listener({ user, session, organization: null, client });
      return () => {};
    },
    on: vi.fn(),
    off: vi.fn(),
    __internal_addNavigationProp: vi.fn(),
  };

  let capturedClerk: unknown = null;
  let capturedAccount: ReturnType<typeof useSharingAccount> | null = null;

  function Harness() {
    capturedClerk = useClerk();
    capturedAccount = useSharingAccount();
    return <div data-testid="signed-in">{String(capturedAccount.signedIn)}</div>;
  }

  await using screen = await render(
    <ClerkProvider
      publishableKey={TEST_PUBLISHABLE_KEY}
      Clerk={fakeClerkJs as never}
      experimental={{ runtimeEnvironment: "headless" } as never}
    >
      <SharingAccountProvider environmentId={EnvironmentId.make("desktop")}>
        <Harness />
      </SharingAccountProvider>
    </ClerkProvider>,
  );

  await expect.element(screen.getByTestId("signed-in")).toHaveTextContent("true");

  // Confirm useClerk() really returned @clerk/react's IsomorphicClerk wrapper,
  // which does NOT expose getFapiClient() on the wrapper itself.
  expect((capturedClerk as { getFapiClient?: unknown }).getFapiClient).toBeUndefined();
  expect(capturedAccount).not.toBeNull();

  // First sign-out revokes sess_phone_1 via the underlying Clerk FAPI client.
  expect(await capturedAccount!.revokeDeviceSignIn(connectSignInId("sess_phone_1"))).toBe(
    "revoked",
  );
  // A subsequent sign-in on the same device creates sess_phone_2; the next sign-out queries live sessions.
  expect(await capturedAccount!.revokeDeviceSignIn(connectSignInId("sess_phone_2"))).toBe(
    "revoked",
  );
  // Once no matching active session remains, revocation reports already_ended.
  expect(await capturedAccount!.revokeDeviceSignIn(connectSignInId("sess_phone_2"))).toBe(
    "already_ended",
  );

  expect(fapiRequests).toEqual([
    { method: "GET", path: "/me/sessions/active", sessionId: "sess_current" },
    { method: "POST", path: "/me/sessions/sess_phone_1/revoke", sessionId: "sess_current" },
    { method: "GET", path: "/me/sessions/active", sessionId: "sess_current" },
    { method: "POST", path: "/me/sessions/sess_phone_2/revoke", sessionId: "sess_current" },
    { method: "GET", path: "/me/sessions/active", sessionId: "sess_current" },
  ]);
});
