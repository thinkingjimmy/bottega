/**
 * [INPUT]: Expo camera, shared pairing validation, and the mobile pairing command.
 * [OUTPUT]: The first-connection scanner and manual form.
 * [POS]: Direct pairing within the setup flow, with retry and field errors in place.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  ConnectionBlockedError,
  ConnectionTransientError,
  isHostCredentialRefusal,
} from "@t3tools/client-runtime/connection";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { RemotePairingCodeMissingError, resolveRemotePairingTarget } from "@t3tools/shared/remote";
import * as Schema from "effect/Schema";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, View } from "react-native";

import { AppText as Text, AppTextInput } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Button } from "../../../components/ui/Button";
import { connectPairingUrl } from "../../../connection/onboarding";
import { cn } from "../../../lib/cn";
import { useAtomCommand } from "../../../state/use-atom-command";
import { buildPairingUrl, extractPairingUrlFromQrPayload, parsePairingUrl } from "../pairing";
import { FirstEnvironmentScreen, SetupNotice } from "./FirstEnvironmentScreen";

const isConnectionBlocked = Schema.is(ConnectionBlockedError);
const isConnectionTransient = Schema.is(ConnectionTransientError);
const isPairingCodeMissing = Schema.is(RemotePairingCodeMissingError);

type SetupPairingError =
  | { readonly field: "address" | "code"; readonly message: string }
  | { readonly title: string; readonly message?: string };

interface PairingDraft {
  readonly address: string;
  readonly code: string;
}

interface PairingScreenProps {
  readonly busy: boolean;
  readonly setupError: string | null;
  readonly onBack: () => void;
  readonly onManual: () => void;
  readonly runConnection: (operation: () => Promise<void>) => Promise<void>;
}

function useFirstPairing(runConnection: PairingScreenProps["runConnection"], manual: boolean) {
  const gt = useGT();
  const messages = useMessages();
  const pair = useAtomCommand(connectPairingUrl, { reportFailure: false });
  const [error, setError] = useState<SetupPairingError | null>(null);

  const submit = (pairingUrl: string) =>
    runConnection(async () => {
      setError(null);
      const result = await pair({ pairingUrl });
      if (result._tag === "Success") return;
      const failure = squashAtomCommandFailure(result);
      if (isConnectionBlocked(failure) && isHostCredentialRefusal(failure)) {
        const message = gt("Create a new pairing link on your computer and try again.");
        setError(
          manual
            ? {
                field: "code",
                message: gt(
                  "Pairing code is invalid or has expired. Create a new pairing link on your computer.",
                ),
              }
            : { title: gt("Pairing code is invalid or has expired"), message },
        );
        return;
      }
      if (
        isConnectionTransient(failure) &&
        (failure.reason === "timeout" ||
          failure.reason === "network" ||
          failure.reason === "transport")
      ) {
        setError({
          title:
            failure.reason === "timeout"
              ? gt("Connection timed out")
              : gt("Could not reach your computer"),
          message: gt("Check the address and make sure Bottega is running on your computer."),
        });
        return;
      }
      setError({
        title: gt("Could not connect"),
        message: errorDisplayMessage(failure, messages) ?? gt("Try again"),
      });
    });

  return { error, setError, submit };
}

function PairingFeedback(props: {
  readonly error: SetupPairingError | null;
  readonly setupError: string | null;
}) {
  if (props.setupError) return <SetupNotice kind="error" title={props.setupError} />;
  if (props.error && "title" in props.error) {
    return <SetupNotice kind="error" title={props.error.title} detail={props.error.message} />;
  }
  return null;
}

function invalidManualField(
  host: string,
  credential: string,
  pairingUrl: string,
): "address" | "code" | null {
  try {
    resolveRemotePairingTarget(credential ? { pairingUrl } : { host, pairingCode: "" });
    return null;
  } catch (failure) {
    return isPairingCodeMissing(failure) ? "code" : "address";
  }
}

export function FirstEnvironmentManual(
  props: PairingScreenProps & {
    readonly draft: PairingDraft;
    readonly onChangeDraft: (draft: PairingDraft) => void;
  },
) {
  const gt = useGT();
  const { error, setError, submit } = useFirstPairing(props.runConnection, true);
  const { address, code } = props.draft;
  const addressError =
    error && "field" in error && error.field === "address" ? error.message : null;
  const codeError = error && "field" in error && error.field === "code" ? error.message : null;

  const connect = () => {
    if (props.busy) return;
    const trimmed = address.trim();
    if (!trimmed) {
      setError({ field: "address", message: gt("Enter an address or a pairing link.") });
      return;
    }
    const parsed = parsePairingUrl(extractPairingUrlFromQrPayload(trimmed));
    const credential = code.trim() || parsed.code;
    const pairingUrl = buildPairingUrl(parsed.host, credential);
    const invalidField = invalidManualField(parsed.host, credential, pairingUrl);
    if (invalidField) {
      setError(
        invalidField === "code"
          ? { field: "code", message: gt("Enter a pairing code or paste a complete pairing link.") }
          : { field: "address", message: gt("Enter a valid address or a complete pairing link.") },
      );
      return;
    }
    void submit(pairingUrl);
  };

  return (
    <FirstEnvironmentScreen
      onBack={props.onBack}
      busy={props.busy}
      title={gt("Connect manually")}
      detail={gt("Paste a pairing link, or enter an address and pairing code.")}
      footer={
        <Button
          fullWidth
          label={
            props.busy
              ? gt("Connecting…")
              : error && "title" in error
                ? gt("Try again")
                : gt("Connect")
          }
          loading={props.busy}
          onPress={connect}
          tone="primary"
        />
      }
    >
      <View className="gap-4">
        <View className="gap-1.5">
          <Text className="text-sm font-t3-semibold">{gt("Address or pairing link")}</Text>
          <AppTextInput
            accessibilityLabel={gt("Address or pairing link")}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="https://…"
            value={address}
            editable={!props.busy}
            className={cn(addressError && "border-danger-foreground")}
            onChangeText={(value) => {
              const parsed = value.trim()
                ? parsePairingUrl(extractPairingUrlFromQrPayload(value))
                : { host: value, code: "" };
              props.onChangeDraft(
                parsed.code
                  ? { address: parsed.host, code: parsed.code }
                  : { address: value, code },
              );
              setError(null);
            }}
          />
          {addressError ? <FieldError message={addressError} /> : null}
        </View>
        <View className="gap-1.5">
          <Text className="text-sm font-t3-semibold">{gt("Pairing code")}</Text>
          <AppTextInput
            accessibilityLabel={gt("Pairing code")}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={gt("Optional with a pairing link")}
            returnKeyType="go"
            editable={!props.busy}
            value={code}
            className={cn(codeError && "border-danger-foreground")}
            onSubmitEditing={connect}
            onChangeText={(value) => {
              props.onChangeDraft({ address, code: value });
              setError(null);
            }}
          />
          {codeError ? <FieldError message={codeError} /> : null}
        </View>
      </View>
      <PairingFeedback error={error} setupError={props.setupError} />
    </FirstEnvironmentScreen>
  );
}

function FieldError(props: { readonly message: string }) {
  return (
    <Text accessibilityLiveRegion="assertive" className="text-sm text-danger-foreground">
      {props.message}
    </Text>
  );
}

export function FirstEnvironmentScanner(props: PairingScreenProps) {
  const gt = useGT();
  const [permission, requestPermission, refreshPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(true);
  const scanned = useRef(false);
  const requestedPermission = useRef(false);
  const { error, setError, submit } = useFirstPairing(props.runConnection, false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the scanner owns the camera permission prompt and observes returns from system settings
  useEffect(() => {
    if (
      permission &&
      !permission.granted &&
      permission.canAskAgain &&
      !requestedPermission.current
    ) {
      requestedPermission.current = true;
      void requestPermission();
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshPermission();
    });
    return () => subscription.remove();
  }, [permission, requestPermission, refreshPermission]);

  const onScan = ({ data }: { readonly data: string }) => {
    if (scanned.current || props.busy) return;
    scanned.current = true;
    setScanning(false);
    try {
      const pairingUrl = extractPairingUrlFromQrPayload(data);
      resolveRemotePairingTarget({ pairingUrl });
      void submit(pairingUrl);
    } catch {
      setError({
        title: gt("Invalid QR code"),
        message: gt("Scan a pairing QR code from Bottega on your computer."),
      });
    }
  };

  const notGranted = permission !== null && !permission.granted;
  return (
    <FirstEnvironmentScreen
      onBack={props.onBack}
      busy={props.busy}
      title={gt("Scan QR code")}
      detail={gt("Point your camera at the pairing QR code on your computer.")}
      footer={
        <>
          {props.busy ? (
            <Button fullWidth tone="primary" label={gt("Connecting…")} loading onPress={() => {}} />
          ) : notGranted ? (
            <Button
              fullWidth
              tone="primary"
              label={permission.canAskAgain ? gt("Allow camera access") : gt("Open Settings")}
              onPress={() => {
                if (permission.canAskAgain) void requestPermission();
                else void Linking.openSettings();
              }}
            />
          ) : !scanning ? (
            <Button
              fullWidth
              tone="primary"
              label={gt("Scan again")}
              onPress={() => {
                scanned.current = false;
                setError(null);
                setScanning(true);
              }}
            />
          ) : null}
          <Button
            fullWidth
            tone="text"
            disabled={props.busy}
            label={gt("Connect manually")}
            onPress={props.onManual}
          />
        </>
      }
    >
      <View className="h-[224px] items-center justify-center overflow-hidden rounded-[24px] bg-black">
        {permission?.granted && scanning ? (
          <CameraView
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={onScan}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {permission?.granted && scanning ? (
          <View pointerEvents="none" className="size-32 rounded-[22px] border-2 border-white/80" />
        ) : (
          <SymbolView name="qrcode.viewfinder" size={112} tintColorClassName="accent-white" />
        )}
      </View>
      {notGranted ? (
        <SetupNotice
          title={gt("Camera access needed")}
          detail={gt("Allow camera access to scan, or connect manually.")}
        />
      ) : null}
      <PairingFeedback error={error} setupError={props.setupError} />
    </FirstEnvironmentScreen>
  );
}
