/**
 * [INPUT]: The saved environment, its connection diagnosis, and recovery actions.
 * [OUTPUT]: Unified connection/approval/diagnostic card inside first setup.
 * [POS]: Shared by direct and Bottega Connect attempts after registration; enters Home automatically on ready.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  ConnectionTransientError,
  connectionDiagnosisText,
  connectionErrorText,
} from "@t3tools/client-runtime/connection";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts";
import { BOTTEGA_CONNECT_NAME } from "@t3tools/shared/bottega/brand";
import * as Schema from "effect/Schema";
import { T, useGT, useMessages } from "gt-react-native";
import { Fragment } from "react";
import { Pressable, View } from "react-native";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { copyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { useEnvironmentPresentation } from "../../../state/presentation";
import type { WorkspaceEnvironment } from "../../../state/workspaceModel";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { useConnectionDiagnosis } from "../ConnectionDiagnosisDetails";
import { useRetryEnvironment } from "../useRetryEnvironment";
import { splitVerificationCodeGroups } from "./FirstEnvironmentLayout.logic";
import { OnboardingButton } from "./FirstEnvironmentPrimitives";
import { FirstEnvironmentScreen, SetupNotice } from "./FirstEnvironmentScreen";

const isConnectionTransient = Schema.is(ConnectionTransientError);
const HOP_MARK = { ok: "✓", failed: "✕", unchecked: "–" } as const;

export function FirstEnvironmentStatus(props: {
  readonly environment: WorkspaceEnvironment;
  readonly busy: boolean;
  readonly setupError: string | null;
  readonly onCancel: () => void;
  readonly onSignInAgain?: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { themeAppearance } = useAppearancePreferences();
  const successColor = themeAppearance === "dark" ? "#34d399" : "#059669";
  const successBg =
    themeAppearance === "dark" ? "rgba(52, 211, 153, 0.14)" : "rgba(5, 150, 105, 0.1)";
  const { environmentId, environmentLabel, isRelayManaged } = props.environment;
  const { presentation } = useEnvironmentPresentation(environmentId);
  const { diagnosis, state } = useConnectionDiagnosis(environmentId, presentation);
  const retry = useRetryEnvironment();
  const failure = state.lastFailure;
  const awaitingApproval =
    presentation?.connection.awaitingApproval === true || failure?.reason === "approval-pending";
  const verificationCode = isConnectionTransient(failure) ? failure.verificationCode : undefined;
  const verificationGroups = verificationCode ? splitVerificationCodeGroups(verificationCode) : [];
  const authFailed =
    isRelayManaged && failure?.reason === "authentication" && failure.hop === "relay";
  const error = presentation ? connectionErrorText(presentation.connection, messages) : null;
  const hasFailure = !awaitingApproval && (diagnosis !== null || error !== null);
  const connecting = !awaitingApproval && !hasFailure;
  const machineKind = resolveEnvironmentMachineKind(presentation?.serverConfig ?? null);
  const moreInfoUrl = diagnosis?.moreInfoUrl;

  const title = awaitingApproval
    ? gt`Waiting for approval`
    : connecting
      ? gt`Connecting to computer`
      : (diagnosis?.headline ?? gt`Could not reach your computer`);

  const detail = awaitingApproval
    ? gt`Approve this device in Sharing & access on your computer. It will connect automatically.`
    : connecting
      ? gt`Opening a session and syncing projects. Home opens automatically once connected.`
      : (diagnosis?.steps[0] ??
        error ??
        gt`Your computer may be asleep or Bottega isn’t running there right now.`);

  return (
    <FirstEnvironmentScreen
      title={title}
      detail={detail}
      onBack={props.onCancel}
      busy={props.busy}
      footer={
        <>
          {authFailed && props.onSignInAgain ? (
            <OnboardingButton
              fullWidth
              tone="primary"
              disabled={props.busy}
              label={gt`Sign in again`}
              onPress={props.onSignInAgain}
            />
          ) : hasFailure ? (
            <OnboardingButton
              fullWidth
              tone="primary"
              icon="arrow.clockwise"
              disabled={props.busy}
              label={gt`Try again`}
              onPress={() => void retry(environmentId)}
            />
          ) : null}
          <OnboardingButton
            fullWidth
            tone={connecting ? "outline" : "ghost"}
            disabled={props.busy}
            label={gt`Cancel connection`}
            onPress={props.onCancel}
          />
        </>
      }
    >
      <View className="gap-3">
        {props.setupError ? <SetupNotice kind="error" title={props.setupError} /> : null}

        <View
          className={cn(
            "overflow-hidden rounded-[10px] border bg-card",
            hasFailure ? "border-danger-border" : "border-border",
          )}
        >
          {/* Unified identity header */}
          <View className="flex-row items-center gap-3 px-3.5 py-3">
            <View className="size-9 items-center justify-center rounded-lg border border-border-subtle bg-subtle">
              <EnvironmentMachineSymbol
                kind={machineKind}
                size={17}
                tintColorClassName="accent-foreground"
              />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-[14.5px] font-t3-semibold text-foreground" numberOfLines={1}>
                {environmentLabel}
              </Text>
              <View className="flex-row items-center gap-1.5">
                {!connecting ? (
                  <View
                    className={cn(
                      "size-[6.5px] rounded-full",
                      hasFailure ? "bg-danger-foreground" : "bg-warning-foreground",
                    )}
                  />
                ) : null}
                <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                  {isRelayManaged ? BOTTEGA_CONNECT_NAME : gt`Direct connection`}
                </Text>
              </View>
            </View>
            {awaitingApproval ? (
              <View className="size-7 items-center justify-center rounded-md bg-subtle">
                <SymbolView
                  name="checkmark.shield"
                  size={14}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              </View>
            ) : hasFailure ? (
              <View className="size-7 items-center justify-center rounded-md bg-danger">
                <SymbolView
                  name="exclamationmark.circle"
                  size={14}
                  tintColorClassName="accent-danger-foreground"
                  type="monochrome"
                />
              </View>
            ) : null}
          </View>

          <View className="h-px bg-border-subtle" />

          {/* Unified status body: approval code, single-spinner progress, or expanded diagnostics */}
          {awaitingApproval ? (
            <View className="gap-3 bg-drawer px-3.5 py-3.5">
              {verificationCode && verificationGroups.length > 0 ? (
                <>
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-t3-semibold text-foreground-muted">
                      {gt`Verification code`}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        copyTextWithHaptic(verificationCode, {
                          target: "connection-verification-code",
                        })
                      }
                      className="flex-row items-center gap-1 rounded-md border border-border bg-card px-2 py-1 active:opacity-70"
                    >
                      <SymbolView
                        name="doc.on.doc"
                        size={12}
                        tintColorClassName="accent-foreground"
                        type="monochrome"
                      />
                      <Text className="text-3xs font-t3-medium text-foreground">{gt`Copy`}</Text>
                    </Pressable>
                  </View>
                  <View
                    accessibilityLabel={verificationCode}
                    className="w-full flex-row items-center justify-center gap-1"
                  >
                    {verificationGroups.map((group, groupIndex) => (
                      <Fragment key={group.id}>
                        {groupIndex > 0 ? (
                          <Text
                            accessible={false}
                            accessibilityElementsHidden
                            importantForAccessibility="no"
                            className="shrink-0 px-0.5 font-mono text-sm font-t3-semibold text-foreground-muted"
                          >
                            -
                          </Text>
                        ) : null}
                        {group.cells.map((cell) => (
                          <View
                            key={cell.id}
                            className="h-11 min-w-0 max-w-9 flex-1 items-center justify-center rounded-lg border border-border bg-card"
                          >
                            <Text
                              selectable
                              numberOfLines={1}
                              className="font-mono text-base font-t3-semibold text-foreground"
                            >
                              {cell.character}
                            </Text>
                          </View>
                        ))}
                      </Fragment>
                    ))}
                  </View>
                  <Text className="text-center text-xs text-foreground-muted">
                    {gt`Match these digits on your computer before approving.`}
                  </Text>
                </>
              ) : (
                <Text className="text-xs leading-relaxed text-foreground-muted">
                  {gt`Waiting for approval on your computer. Once approved, this device opens Home automatically.`}
                </Text>
              )}
            </View>
          ) : connecting ? (
            <View className="gap-2.5 bg-drawer px-3.5 py-3.5">
              <View className="flex-row items-center gap-2.5">
                <View
                  className="size-[18px] items-center justify-center rounded-md"
                  style={{ backgroundColor: successBg }}
                >
                  <SymbolView
                    name="checkmark"
                    size={11}
                    tintColor={successColor}
                    type="monochrome"
                  />
                </View>
                <Text className="min-w-0 flex-1 text-xs text-foreground-muted">
                  {isRelayManaged
                    ? gt`Connected to ${{ product: BOTTEGA_CONNECT_NAME }} relay`
                    : gt`Reached local host`}
                </Text>
              </View>
              <View className="flex-row items-center gap-2.5">
                <View className="size-[18px] items-center justify-center">
                  <AppActivityIndicator size="small" colorClassName="accent-foreground" />
                </View>
                <Text className="min-w-0 flex-1 text-xs font-t3-medium text-foreground">
                  {isRelayManaged
                    ? gt`Handshaking and checking host approval…`
                    : gt`Opening session and syncing projects…`}
                </Text>
              </View>
            </View>
          ) : (
            <View className="gap-3 bg-drawer px-3.5 py-3.5">
              {diagnosis ? (
                <>
                  <View className="gap-1">
                    {diagnosis.hops.map((hop) => (
                      <Text
                        key={hop.hop}
                        className={cn(
                          "text-xs",
                          hop.result === "failed"
                            ? "font-t3-medium text-danger-foreground"
                            : "text-foreground-muted",
                        )}
                      >
                        {hop.result === "failed"
                          ? gt`${{ mark: HOP_MARK[hop.result] }}  ${{ hop: hop.label }} · Failed`
                          : hop.result === "unchecked"
                            ? gt`${{ mark: HOP_MARK[hop.result] }}  ${{ hop: hop.label }} · Not checked`
                            : `${HOP_MARK[hop.result]}  ${hop.label}`}
                      </Text>
                    ))}
                  </View>

                  {diagnosis.steps.length > 0 ? (
                    <View className="gap-1">
                      <Text className="text-3xs font-t3-semibold text-foreground">
                        <T>What to try</T>
                      </Text>
                      {diagnosis.steps.map((step, index) => (
                        <Text key={step} className="text-xs leading-relaxed text-foreground-muted">
                          {`${index + 1}. ${step}`}
                        </Text>
                      ))}
                    </View>
                  ) : null}

                  <View className="rounded-md border border-border-subtle bg-card px-2.5 py-2">
                    <Text selectable className="font-mono text-3xs leading-4 text-foreground-muted">
                      {diagnosis.facts.map(([label, value]) => `${label}: ${value}`).join("\n")}
                    </Text>
                  </View>

                  <View className="gap-2">
                    <OnboardingButton
                      fullWidth
                      size="sm"
                      tone="outline"
                      icon="doc.on.doc"
                      label={gt`Copy diagnostics`}
                      onPress={() => {
                        copyTextWithHaptic(connectionDiagnosisText(environmentLabel, diagnosis), {
                          target: "connection-diagnostics",
                        });
                      }}
                    />
                    {moreInfoUrl ? (
                      <OnboardingButton
                        fullWidth
                        size="sm"
                        tone="ghost"
                        icon="safari"
                        label={gt`More info`}
                        onPress={() => void tryOpenExternalUrl(moreInfoUrl)}
                      />
                    ) : null}
                  </View>
                </>
              ) : (
                <Text className="text-xs leading-relaxed text-danger-foreground">
                  {error ?? gt`Could not connect`}
                </Text>
              )}
            </View>
          )}
        </View>
      </View>
    </FirstEnvironmentScreen>
  );
}
