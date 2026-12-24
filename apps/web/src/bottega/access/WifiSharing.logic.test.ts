/**
 * [INPUT]: Requested device grants and controlled completion of pairing commands.
 * [OUTPUT]: Checks which request triggers rotation and which credential stays valid.
 * [POS]: Unit tests for replacement of Wi-Fi pairing credentials.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  AuthOrchestrationReadScope,
  type AuthPairingCredentialResult,
} from "@t3tools/contracts/auth";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it } from "vite-plus/test";
import type { WifiGrant } from "./accessState";
import {
  replaceWifiCredential,
  wifiCredentialRefreshDelay,
  wifiCredentialRequest,
} from "./WifiSharing.logic";

it("refreshes the code for a new device name or effective grant", () => {
  const held = [AuthOrchestrationReadScope, AuthFilesystemReadScope];
  const grant: WifiGrant = {
    label: "Phone",
    preset: "custom",
    scopes: [AuthOrchestrationReadScope, AuthFilesystemReadScope],
  };
  const original = wifiCredentialRequest(grant, held);
  const refresh = (next: WifiGrant) =>
    wifiCredentialRefreshDelay({
      ready: true,
      hasCredential: true,
      issuedSignature: original.signature,
      signature: wifiCredentialRequest(next, held).signature,
    });

  const renamed = { ...grant, label: " Work phone " };
  const restricted = { ...grant, scopes: [AuthOrchestrationReadScope, AuthFilesystemWriteScope] };
  expect(refresh(renamed)).not.toBeNull();
  expect(wifiCredentialRequest(renamed, held).input.label).toBe("Work phone");
  expect(refresh(restricted)).not.toBeNull();
  expect(wifiCredentialRequest(restricted, held).input.scopes).toEqual([
    AuthOrchestrationReadScope,
  ]);
  expect(
    refresh({ ...grant, label: " Phone ", scopes: [...held, AuthFilesystemWriteScope] }),
  ).toBeNull();
});

const credential: AuthPairingCredentialResult = {
  id: "replacement",
  credential: "new-code",
  expiresAt: DateTime.makeUnsafe("2026-01-01T00:10:00Z"),
};

it("removes the previous credential before issuing a replacement", async () => {
  const revoked = Promise.withResolvers<void>();
  const activeCodes = new Set(["previous"]);
  const replacing = replaceWifiCredential({
    revokeCurrent: async () => {
      await revoked.promise;
      return activeCodes.delete("previous");
    },
    isCurrent: () => true,
    issue: async () => {
      expect(activeCodes.size).toBe(0);
      activeCodes.add(credential.id);
      return AsyncResult.success(credential);
    },
    revokeStale: (id) => activeCodes.delete(id),
    settle: (result) => expect(result).toMatchObject({ _tag: "Success", value: credential }),
  });
  expect([...activeCodes]).toEqual(["previous"]);

  revoked.resolve();
  await replacing;

  expect([...activeCodes]).toEqual([credential.id]);
});

it("keeps the previous credential as the only one when revocation fails", async () => {
  const activeCodes = new Set(["previous"]);
  await replaceWifiCredential({
    revokeCurrent: async () => false,
    isCurrent: () => true,
    issue: async () => {
      activeCodes.add(credential.id);
      return AsyncResult.success(credential);
    },
    revokeStale: (id) => activeCodes.delete(id),
    settle: (result) => expect(result).toBeNull(),
  });
  expect([...activeCodes]).toEqual(["previous"]);
});

it("revokes a late credential without showing it after a newer request starts", async () => {
  const started = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<AuthPairingCredentialResult>();
  const activeCodes = new Set<string>();
  const displayed: string[] = [];
  let current = true;
  const replacing = replaceWifiCredential({
    revokeCurrent: async () => true,
    isCurrent: () => current,
    issue: async () => {
      started.resolve();
      const result = await delivered.promise;
      activeCodes.add(result.id);
      return AsyncResult.success(result);
    },
    revokeStale: (id) => activeCodes.delete(id),
    settle: (result) => {
      if (result?._tag === "Success") displayed.push(result.value.id);
    },
  });

  await started.promise;
  current = false;
  delivered.resolve(credential);
  await replacing;

  expect([...activeCodes]).toEqual([]);
  expect(displayed).toEqual([]);
});
