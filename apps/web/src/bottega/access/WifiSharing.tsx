/**
 * [INPUT]: The access snapshot, outbound pairing commands, and local network settings.
 * [OUTPUT]: Expiring pairing credentials (QR code for phones, code for computers) and the pairing input.
 * [POS]: The Wi-Fi branches of sharing onboarding.
 * [PROTOCOL]: Update this header when making changes.
 */

import { connectionErrorText } from "@t3tools/client-runtime/connection";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthAccessWriteScope,
  type AuthPairingCredentialResult,
  type EnvironmentId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { T, useGT, useMessages } from "gt-react";
import { CopyIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import {
  parsePairingUrlFields,
  parseRemotePairingFields,
} from "~/components/settings/ConnectionsSettings.logic";
import { resolveDesktopPairingUrl } from "~/components/settings/pairingUrls";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { QRCodeSvg } from "~/components/ui/qr-code";
import { connectPairing } from "~/connection/onboarding";
import { cn } from "~/lib/utils";
import { authEnvironment } from "~/state/auth";
import { useEnvironment } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";
import { readEnvironmentScope } from "~/state/session";
import type { WifiGrant } from "./accessState";
import { StepWaiting } from "./parts/StepList";
import type { SharingHost } from "./useSharingAccess";
import {
  replaceWifiCredential,
  wifiCredentialRefreshDelay,
  wifiCredentialRequest,
} from "./WifiSharing.logic";

export function WifiPairingCredential({
  host,
  grant,
  showQr,
}: {
  readonly host: SharingHost;
  readonly grant: WifiGrant;
  readonly showQr: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const create = useAtomCommand(authEnvironment.createPairingCredential, { reportFailure: false });
  const revoke = useAtomCommand(authEnvironment.revokePairingLink, { reportFailure: false });
  const credentialRef = useRef<AuthPairingCredentialResult | null>(null);
  const requestSeq = useRef(0);
  const pendingCopyRef = useRef(false);
  const syncTimerRef = useRef<number | null>(null);
  const [credential, setCredential] = useState<AuthPairingCredentialResult | null>(null);
  const [issuedSignature, setIssuedSignature] = useState<string | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  const { environmentId, lanEndpoint, pairingDenial } = host;
  const { input, signature } = wifiCredentialRequest(grant, host.scopes);
  const { scopes } = input;
  const canIssue = Boolean(environmentId && lanEndpoint && host.canWrite && !pairingDenial);
  const ready = canIssue && scopes.length > 0;

  async function revokeCurrent(environmentId: EnvironmentId): Promise<boolean> {
    const active = credentialRef.current;
    if (!active || DateTime.toEpochMillis(active.expiresAt) <= Date.now()) return true;
    const result = await revoke({ environmentId, input: { id: active.id } });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result))
        setError(gt("Could not revoke the previous pairing code."));
      return false;
    }
    credentialRef.current = null;
    setCredential(null);
    return true;
  }

  async function writePairingUrl(targetUrl: string) {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopyState("copied");
    } catch {
      setCopyState("manual");
    }
  }

  async function generate(targetSignature = signature) {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (
      !ready ||
      !environmentId ||
      !readEnvironmentScope(environmentId, AuthAccessWriteScope) ||
      !scopes.every((scope) => readEnvironmentScope(environmentId, scope))
    ) {
      pendingCopyRef.current = false;
      return;
    }
    const seq = ++requestSeq.current;
    setBusy(true);
    setError(null);
    setCopyState("idle");
    await replaceWifiCredential({
      revokeCurrent: () => revokeCurrent(environmentId),
      isCurrent: () => seq === requestSeq.current,
      issue: () => create({ environmentId, input }),
      revokeStale: (id) => void revoke({ environmentId, input: { id } }),
      settle: (result) => {
        if (result?._tag === "Success") {
          credentialRef.current = result.value;
          setClock(Date.now());
          setCredential(result.value);
          setIssuedSignature(targetSignature);
          if (pendingCopyRef.current && lanEndpoint) {
            pendingCopyRef.current = false;
            void writePairingUrl(resolveDesktopPairingUrl(lanEndpoint, result.value.credential));
          }
        } else {
          pendingCopyRef.current = false;
          if (result && !isAtomCommandInterrupted(result)) {
            setError(
              thrownErrorMessage(squashAtomCommandFailure(result), m) ??
                gt("Failed to create pairing URL."),
            );
          }
        }
        setBusy(false);
      },
    });
  }

  const syncCredential = useEffectEvent((targetSignature: string) => {
    syncTimerRef.current = null;
    if (!ready) {
      if (environmentId && credentialRef.current) {
        void revokeCurrent(environmentId).then(() => setIssuedSignature(null));
      }
      return;
    }
    void generate(targetSignature);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Revoke and reissue the pairing credential when permissions or device name change.
  useEffect(() => {
    if (!canIssue) return;
    const delay = wifiCredentialRefreshDelay({
      ready,
      signature,
      issuedSignature,
      hasCredential: credentialRef.current !== null,
    });
    if (delay === null) return;
    const timer = window.setTimeout(() => syncCredential(signature), delay);
    syncTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (syncTimerRef.current === timer) syncTimerRef.current = null;
    };
  }, [canIssue, ready, signature, issuedSignature]);

  const expiresAt = credential ? DateTime.toEpochMillis(credential.expiresAt) : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Update this credential's expiry countdown while it is visible.
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= expiresAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  if (!canIssue || !lanEndpoint) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {pairingDenial ??
          gt("A local network address and permission to create pairing codes are required.")}
      </p>
    );
  }
  if (scopes.length === 0) return null;
  const remaining = expiresAt === null ? 0 : Math.max(0, Math.ceil((expiresAt - clock) / 1000));
  const stale = issuedSignature !== signature;
  if (!credential && !error && (busy || stale)) {
    return <StepWaiting>{gt("Generating pairing code…")}</StepWaiting>;
  }
  if (!credential || remaining === 0) {
    return (
      <div className="grid justify-items-start gap-2">
        {credential ? (
          <p className="text-sm text-muted-foreground" role="status">
            <T>This pairing code expired and no longer works.</T>
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <Button disabled={busy} onClick={() => void generate()}>
          {busy ? gt("Generating…") : gt("Generate a new code")}
        </Button>
      </div>
    );
  }
  const url = resolveDesktopPairingUrl(lanEndpoint, credential.credential);
  const countdown = [Math.floor(remaining / 60), remaining % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
  async function copy() {
    if (busy) {
      pendingCopyRef.current = true;
      return;
    }
    if (stale) {
      pendingCopyRef.current = true;
      void generate(signature);
      return;
    }
    await writePairingUrl(url);
  }

  const pairingCode = credential.credential.match(/.{1,4}/gu)?.join(" ") ?? credential.credential;
  return (
    <div className={cn("flex flex-wrap items-center gap-4", (busy || stale) && "opacity-60")}>
      {showQr ? (
        <div className="overflow-hidden rounded-xl border border-border bg-white p-1.5">
          <QRCodeSvg value={url} size={136} marginSize={2} title={gt("Pairing QR code")} />
        </div>
      ) : null}
      <div className="grid min-w-48 flex-1 gap-2">
        <span className="font-medium">
          {showQr ? (
            <T>Scan with Bottega on your phone</T>
          ) : (
            <T>Enter this code on the other computer</T>
          )}
        </span>
        <output
          aria-label={gt("Pairing code")}
          className="font-mono text-2xl font-semibold tracking-widest select-all"
        >
          {pairingCode}
        </output>
        <span className="text-xs text-muted-foreground">
          {gt("Address {address}", { address: lanEndpoint })}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">
            {busy || stale
              ? gt("Updating pairing code…")
              : gt("Single use · expires in {time}", { time: countdown })}
          </span>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy || stale}
            onClick={() => void generate()}
          >
            <T>Regenerate</T>
          </Button>
        </div>
        <div>
          <Button size="xs" variant="outline" onClick={() => void copy()}>
            <CopyIcon aria-hidden />
            {copyState === "copied" ? gt("Copied") : gt("Copy pairing link")}
          </Button>
        </div>
        {copyState === "manual" ? (
          <Input
            aria-label={gt("Pairing link")}
            value={url}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
          />
        ) : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <StepWaiting>
          {showQr
            ? gt("Waiting for your phone to connect. This finishes on its own.")
            : gt("Waiting for the other computer to connect. This finishes on its own.")}
        </StepWaiting>
      </div>
    </div>
  );
}

export function WifiPairingInput({
  onConnected,
  onConnecting,
}: {
  readonly onConnected: (name: string) => void;
  readonly onConnecting?: (() => void) | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const pair = useAtomCommand(connectPairing, { reportFailure: false });
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [registeredId, setRegisteredId] = useState<EnvironmentId | null>(null);
  const registered = useEnvironment(registeredId);
  const connectedName = registered?.connection.phase === "connected" ? registered.label : null;
  const reportConnected = useEffectEvent(onConnected);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Finish after the real connection supervisor reaches the paired computer.
  useEffect(() => {
    if (connectedName !== null) reportConnected(connectedName);
  }, [connectedName]);
  const pastedLink = parsePairingUrlFields(code);
  async function connect() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const input =
        pastedLink ??
        parseRemotePairingFields({ host: address, pairingCode: code.replace(/[\s-]/gu, "") }, m);
      const result = await pair(input);
      if (result._tag === "Success") {
        setRegisteredId(result.value);
        onConnecting?.();
      } else if (!isAtomCommandInterrupted(result)) {
        setError(
          thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt("Failed to add backend."),
        );
      }
    } catch (cause) {
      setError(thrownErrorMessage(cause, m) ?? gt("Failed to add backend."));
    }
    setBusy(false);
  }
  const connectionMessage = registered ? connectionErrorText(registered.connection, m) : null;
  return (
    <form
      className="flex max-w-lg flex-col items-start gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        void connect();
      }}
    >
      <label className="grid w-full gap-1.5 text-sm font-medium">
        <span>
          <T>Pairing code or pairing link</T>
        </span>
        <Input
          value={code}
          placeholder={gt("For example, ABCD EFGH or http://…")}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {!pastedLink ? (
        <label className="grid w-full gap-1.5 text-sm font-medium">
          <span>
            <T>Host address</T>
          </span>
          <Input
            value={address}
            placeholder={gt("For example, 192.168.1.10:3773")}
            onChange={(event) => setAddress(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {connectionMessage ? (
        <p role="status" className="text-sm text-muted-foreground">
          {connectionMessage}
        </p>
      ) : null}
      <Button
        type="submit"
        size="sm"
        disabled={busy || !code.trim() || (!pastedLink && !address.trim())}
      >
        {busy ? gt("Connecting…") : gt("Connect")}
      </Button>
    </form>
  );
}
