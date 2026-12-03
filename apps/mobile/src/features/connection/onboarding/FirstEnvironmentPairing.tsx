/**
 * [INPUT]: Expo camera, FrostedCutout, shared pairing validation, and the mobile pairing command.
 * [OUTPUT]: The redesigned first-connection scanner and grouped manual form.
 * [POS]: Direct pairing within the setup flow, aligned with Bottega's 6/8/10/14px product chrome.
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

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text, AppTextInput } from "../../../components/ui/AppText";
import { FrostedCutout } from "../../../components/ui/FrostedCutout";
import { connectPairingUrl } from "../../../connection/onboarding";
import { cn } from "../../../lib/cn";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { buildPairingUrl, extractPairingUrlFromQrPayload, parsePairingUrl } from "../pairing";
import { OnboardingButton } from "./FirstEnvironmentPrimitives";
import { FirstEnvironmentScreen, SetupNotice } from "./FirstEnvironmentScreen";

const isConnectionBlocked = Schema.is(ConnectionBlockedError);
const isConnectionTransient = Schema.is(ConnectionTransientError);
const isPairingCodeMissing = Schema.is(RemotePairingCodeMissingError);

const SCAN_HEIGHT = 248;
const SCAN_RETICLE_SIZE = 136;
const SCAN_RETICLE_TOP = 34;
const SCAN_RETICLE_RADIUS = 12;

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
        const message = gt`Create a new pairing link on your computer and try again.`;
        setError(
          manual
            ? {
                field: "code",
                message: gt`Pairing code is invalid or has expired. Create a new pairing link on your computer.`,
              }
            : { title: gt`Pairing code is invalid or has expired`, message },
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
              ? gt`Connection timed out`
              : gt`Could not reach your computer`,
          message: gt`Check the address and make sure Bottega is running on your computer.`,
        });
        return;
      }
      setError({
        title: gt`Could not connect`,
        message: errorDisplayMessage(failure, messages) ?? gt`Try again`,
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
  const { themeAppearance } = useAppearancePreferences();
  const successColor = themeAppearance === "dark" ? "#34d399" : "#059669";
  const { error, setError, submit } = useFirstPairing(props.runConnection, true);
  const [autoSplit, setAutoSplit] = useState(false);
  const { address, code } = props.draft;
  const addressError =
    error && "field" in error && error.field === "address" ? error.message : null;
  const codeError = error && "field" in error && error.field === "code" ? error.message : null;
  const hasFieldError = Boolean(addressError || codeError);

  const connect = () => {
    if (props.busy) return;
    const trimmed = address.trim();
    if (!trimmed) {
      setError({ field: "address", message: gt`Enter an address or a pairing link.` });
      return;
    }
    const parsed = parsePairingUrl(extractPairingUrlFromQrPayload(trimmed));
    const credential = code.trim() || parsed.code;
    const pairingUrl = buildPairingUrl(parsed.host, credential);
    const invalidField = invalidManualField(parsed.host, credential, pairingUrl);
    if (invalidField) {
      setError(
        invalidField === "code"
          ? { field: "code", message: gt`Enter a pairing code or paste a complete pairing link.` }
          : { field: "address", message: gt`Enter a valid address or a complete pairing link.` },
      );
      return;
    }
    void submit(pairingUrl);
  };

  return (
    <FirstEnvironmentScreen
      onBack={props.onBack}
      busy={props.busy}
      title={gt`Connect manually`}
      detail={gt`Paste a pairing link, or enter an address and pairing code.`}
      footer={
        <OnboardingButton
          fullWidth
          tone="primary"
          label={
            props.busy ? gt`Connecting…` : error && "title" in error ? gt`Try again` : gt`Connect`
          }
          trailingIcon={props.busy ? undefined : "arrow.right"}
          loading={props.busy}
          onPress={connect}
        />
      }
    >
      <View className="gap-3">
        <View
          className={cn(
            "overflow-hidden rounded-[10px] border bg-card",
            hasFieldError ? "border-danger-foreground" : "border-border",
          )}
        >
          <View className="px-3 py-2.5">
            <Text className="text-3xs font-t3-semibold text-foreground-muted">
              {gt`Address or pairing link`}
            </Text>
            <AppTextInput
              accessibilityLabel={gt`Address or pairing link`}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="https://192.168.1.42:3773"
              value={address}
              editable={!props.busy}
              className="min-h-8 rounded-none border-0 bg-transparent px-0 py-1 text-[15px]"
              onChangeText={(value) => {
                const parsed = value.trim()
                  ? parsePairingUrl(extractPairingUrlFromQrPayload(value))
                  : { host: value, code: "" };
                if (parsed.code) {
                  props.onChangeDraft({ address: parsed.host, code: parsed.code });
                  setAutoSplit(true);
                } else {
                  props.onChangeDraft({ address: value, code });
                  setAutoSplit(false);
                }
                setError(null);
              }}
            />
          </View>
          <View className="h-px bg-border-subtle" />
          <View className="px-3 py-2.5">
            <Text className="text-3xs font-t3-semibold text-foreground-muted">
              {gt`Pairing code`}
            </Text>
            <AppTextInput
              accessibilityLabel={gt`Pairing code`}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={gt`Optional with a pairing link`}
              returnKeyType="go"
              editable={!props.busy}
              value={code}
              className="min-h-8 rounded-none border-0 bg-transparent px-0 py-1 text-[15px]"
              onSubmitEditing={connect}
              onChangeText={(value) => {
                props.onChangeDraft({ address, code: value });
                setAutoSplit(false);
                setError(null);
              }}
            />
          </View>
        </View>

        {addressError ? (
          <SetupNotice kind="error" title={addressError} />
        ) : codeError ? (
          <SetupNotice kind="error" title={codeError} />
        ) : autoSplit ? (
          <View className="flex-row items-center gap-1.5">
            <SymbolView name="checkmark" size={14} tintColor={successColor} type="monochrome" />
            <Text className="text-xs font-t3-medium" style={{ color: successColor }}>
              {gt`Detected host address and pairing code automatically`}
            </Text>
          </View>
        ) : (
          <Text className="text-xs leading-relaxed text-foreground-muted">
            {gt`For machines on your local network or tailnet. Credentials stay on your computer.`}
          </Text>
        )}

        <PairingFeedback error={error} setupError={props.setupError} />
      </View>
    </FirstEnvironmentScreen>
  );
}

export function FirstEnvironmentScanner(props: PairingScreenProps) {
  const gt = useGT();
  const { themeAppearance } = useAppearancePreferences();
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
        title: gt`Invalid QR code`,
        message: gt`Scan a pairing QR code from Bottega on your computer.`,
      });
    }
  };

  const notGranted = permission !== null && !permission.granted;
  const cameraActive = permission?.granted === true && scanning;
  const hasInvalidError = error !== null && "title" in error;

  return (
    <FirstEnvironmentScreen
      onBack={props.onBack}
      busy={props.busy}
      title={gt`Scan QR code`}
      detail={gt`Point your camera at the pairing QR code on your computer.`}
      footer={
        <>
          {props.busy ? (
            <OnboardingButton
              fullWidth
              tone="primary"
              label={gt`Connecting…`}
              loading
              onPress={() => {}}
            />
          ) : notGranted ? (
            <OnboardingButton
              fullWidth
              tone="primary"
              label={permission.canAskAgain ? gt`Allow camera access` : gt`Open Settings`}
              onPress={() => {
                if (permission.canAskAgain) void requestPermission();
                else void Linking.openSettings();
              }}
            />
          ) : !scanning ? (
            <OnboardingButton
              fullWidth
              tone="primary"
              label={gt`Scan again`}
              onPress={() => {
                scanned.current = false;
                setError(null);
                setScanning(true);
              }}
            />
          ) : null}
          <OnboardingButton
            fullWidth
            tone="outline"
            icon="link"
            disabled={props.busy}
            label={gt`Connect manually`}
            onPress={props.onManual}
          />
        </>
      }
    >
      <View className="gap-3">
        <View
          className="overflow-hidden rounded-[14px] border border-border bg-[#141416]"
          style={styles.scannerFrame}
        >
          {cameraActive ? (
            <>
              <CameraView
                active
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={onScan}
                style={StyleSheet.absoluteFill}
              />
              <FrostedCutout
                cutoutTop={SCAN_RETICLE_TOP}
                cutoutWidth={SCAN_RETICLE_SIZE}
                cutoutHeight={SCAN_RETICLE_SIZE}
                cutoutRadius={SCAN_RETICLE_RADIUS}
                appearance={themeAppearance === "light" ? "light" : "dark"}
              />
            </>
          ) : null}

          <View
            pointerEvents="none"
            className="absolute inset-x-0 items-center gap-3.5"
            style={{ top: SCAN_RETICLE_TOP }}
          >
            <View
              className={cn(
                "items-center justify-center border-2",
                hasInvalidError ? "border-danger-foreground" : "border-white/85",
              )}
              style={styles.reticle}
            >
              {cameraActive ? null : (
                <SymbolView
                  name={hasInvalidError ? "exclamationmark.circle" : "qrcode.viewfinder"}
                  size={40}
                  tintColorClassName={hasInvalidError ? "accent-danger-foreground" : "accent-white"}
                  type="monochrome"
                />
              )}
            </View>
            <Text className="px-4 text-center text-xs font-t3-medium text-white/85">
              {cameraActive
                ? gt`Align QR code inside frame`
                : notGranted
                  ? gt`Camera access needed`
                  : hasInvalidError
                    ? error.title
                    : gt`Scan paused`}
            </Text>
          </View>
        </View>

        {notGranted ? (
          <SetupNotice
            title={gt`Camera access needed`}
            detail={gt`Allow camera access to scan, or connect manually.`}
          />
        ) : !hasInvalidError && !props.setupError ? (
          <Text className="text-xs leading-relaxed text-foreground-muted">
            {gt`Run ${{ command: "bottega pair" }} or open Settings → Sharing & access → Add device on your computer.`}
          </Text>
        ) : null}

        <PairingFeedback error={error} setupError={props.setupError} />
      </View>
    </FirstEnvironmentScreen>
  );
}

const styles = StyleSheet.create({
  scannerFrame: {
    height: SCAN_HEIGHT,
  },
  reticle: {
    width: SCAN_RETICLE_SIZE,
    height: SCAN_RETICLE_SIZE,
    borderRadius: SCAN_RETICLE_RADIUS,
  },
});
