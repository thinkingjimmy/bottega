/**
 * [INPUT]: Environment ID, source control provider kind, discovery query, and server settings.
 * [OUTPUT]: Unified L3 provider detail screen combining status, integrated CLI setup/login/error guidance, conditional offered toggle, and credentials.
 * [POS]: Replaces the raw prose detail view in SettingsSourceControlProviderRouteScreen for all 7 source control providers.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useFocusEffect } from "@react-navigation/native";
import { sourceControlInstallHintText } from "@t3tools/client-runtime/contract-labels";
import { isSourceControlProviderOffered } from "@t3tools/client-runtime/operations/projects";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import type {
  SourceControlProviderDiscoveryItem,
  SourceControlProviderKind,
} from "@t3tools/contracts/sourceControl";
import * as Clipboard from "expo-clipboard";
import { T, useGT, useMessages } from "gt-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { ScreenScrollView as ScrollView } from "../../../components/ui/ScreenScrollView";
import { cn } from "../../../lib/cn";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { useEnvironments } from "../../../state/environments";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useEnvironmentsWithScope } from "../../../state/session";
import { sourceControlEnvironment } from "../../../state/sourceControl";
import { useAtomCommand } from "../../../state/use-atom-command";
import {
  ConnectionStatusDot,
  type ConnectionStatusDotState,
} from "../../connection/ConnectionStatusDot";
import { SettingsScreen } from "../../settings/components/SettingsScreen";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import { SourceControlAccountSections } from "../../settings/components/SourceControlAccounts";
import {
  SourceControlHostFieldsForm,
  SourceControlTokenForm,
} from "../../settings/components/SourceControlProvidersSection";
import { AppSignInRow } from "../../settings/components/SourceControlSignInSection";
import type { SettingsTarget } from "../../settings/settings-environment-filter";
import {
  classifySourceControlProvider,
  extractProviderCliGuidance,
  shouldShowProviderOfferedSwitch,
  type ProviderStatusTone,
} from "./sourceControlSettings.logic";

function dotStateForDetailTone(tone: ProviderStatusTone): ConnectionStatusDotState {
  switch (tone) {
    case "ready":
      return "connected";
    case "warn":
      return "connecting";
    case "error":
      return "error";
    case "neutral":
    case "muted":
      return "available";
  }
}

function titleClassForDetailTone(tone: ProviderStatusTone): string {
  switch (tone) {
    case "warn":
      return "text-warning-foreground";
    case "error":
      return "text-danger-foreground";
    case "ready":
    case "neutral":
    case "muted":
      return "text-foreground";
  }
}

export function SourceControlProviderDetailScreen(props: {
  readonly environmentId: EnvironmentId;
  readonly kind: SourceControlProviderKind;
}) {
  const gt = useGT();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  const { environmentId, kind } = props;
  const { environments } = useEnvironments();
  const environment = environments.find(
    (entry): entry is SettingsTarget =>
      entry.environmentId === environmentId &&
      entry.connection.phase === "connected" &&
      entry.serverConfig !== null,
  );
  const writable = useEnvironmentsWithScope(
    environment ? [environment] : [],
    AuthSettingsWriteScope,
  );
  const canWrite = writable.has(environmentId);
  const definition = sourceControlClients.find(kind);
  const discovery = useEnvironmentQuery(
    sourceControlEnvironment.discovery({ environmentId, input: {} }),
  );
  const canUpdate = useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId));
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save source control providers",
  });

  const refreshDiscovery = discovery.refresh;
  const discoveryPending = discovery.isPending;
  useFocusEffect(
    useCallback(() => {
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active" && !discoveryPending) refreshDiscovery();
      });
      return () => subscription.remove();
    }, [discoveryPending, refreshDiscovery]),
  );

  const [copiedCommand, setCopiedCommand] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clears the copy-feedback reset timer on unmount.
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyToClipboard = (command: string) => {
    void Clipboard.setStringAsync(command).catch(() => undefined);
    setCopiedCommand(command);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedCommand(null);
      copyTimerRef.current = null;
    }, 2000);
  };

  const item: SourceControlProviderDiscoveryItem | undefined =
    discovery.data?.sourceControlProviders.find((entry) => entry.kind === kind);
  const credentials = definition?.credentials;
  const appSignIn = item?.appSignIn === true ? credentials?.appSignIn : undefined;
  const disabled = !canWrite || !canUpdate;
  const policy = environment?.serverConfig.managedPolicy;
  const offeredMap = environment?.serverConfig.settings.offeredSourceControlProviders;
  const offeredValue = isSourceControlProviderOffered(offeredMap, kind);

  const classified = item ? classifySourceControlProvider(item) : null;
  const guidance = item ? extractProviderCliGuidance(item, definition) : null;
  const showOffered = item ? shouldShowProviderOfferedSwitch(item, offeredMap) : false;
  const showOfferedPrimary = showOffered && classified?.category === "authenticated";
  const showOfferedFallback = showOffered && classified?.category !== "authenticated";

  const offeredSwitchSection =
    environment && item ? (
      <SettingsSection
        footer={gt`When turned off, ${{ provider: item.label }} is hidden from clone and publish targets on this computer.`}
      >
        <SettingsSwitchRow
          label={gt`Show when adding or publishing projects`}
          value={offeredValue}
          disabled={disabled}
          onValueChange={(value) =>
            void updateSettings({
              environmentId,
              input: { patch: { offeredSourceControlProviders: { [item.kind]: value } } },
            })
          }
        />
      </SettingsSection>
    ) : null;

  let statusTitle = "";
  let statusDescription = "";
  let cliStepTitle: string | null = null;
  let cliCommand: string | null = null;
  let docsUrl: string | null = null;
  let diagnosticDetail: string | null = null;
  let showCardCheckAgain = false;

  if (item && classified && guidance) {
    if (classified.category === "authenticated") {
      statusTitle = classified.account
        ? gt`Authenticated as ${{ account: classified.account }}`
        : gt`Authenticated`;
      statusDescription =
        classified.authDetail ??
        (item.executable
          ? gt`Signed in through ${{ tool: item.executable }} on this computer.`
          : gt`Connected on this computer.`);
    } else if (classified.category === "unavailable") {
      statusTitle = gt`Not available on this server`;
      if (guidance.isProbeDiagnostic) {
        statusDescription = sourceControlInstallHintText(item.installHint, messages);
        diagnosticDetail =
          classified.probeDetail && classified.probeDetail !== statusDescription
            ? classified.probeDetail
            : null;
        showCardCheckAgain = true;
      } else {
        cliStepTitle = gt`Install CLI on your computer`;
        cliCommand = guidance.installCommand;
        docsUrl = guidance.docsUrl;
        if (cliCommand === null || item.kind === "azure-devops") {
          statusDescription = sourceControlInstallHintText(item.installHint, messages);
        } else if (guidance.supportsInAppCredentials) {
          statusDescription = gt`The ${{ provider: item.label }} CLI was not found on this computer. Install it in your terminal, or save credentials below.`;
        } else {
          statusDescription = gt`The ${{ provider: item.label }} CLI was not found on this computer. Install and sign in on your computer to enable it.`;
        }
      }
    } else if (classified.category === "credentials-rejected") {
      statusTitle = gt`Credential rejected`;
      statusDescription =
        classified.authDetail ??
        gt`Saved credentials were rejected on this computer. Replace or remove them below.`;
      showCardCheckAgain = true;
    } else if (classified.category === "unauthenticated-cli") {
      statusTitle = gt`Not signed in on this server`;
      statusDescription =
        classified.authDetail ??
        (guidance.supportsInAppCredentials
          ? gt`Detected ${{ tool: item.executable ?? item.label }} on this computer. Sign in via terminal, or save credentials below.`
          : gt`Detected ${{ tool: item.executable ?? item.label }} on this computer. Run the sign-in command in its terminal to authenticate.`);
      if (classified.cliInstalled && guidance.loginCommand !== null) {
        cliStepTitle = gt`Sign in on your computer`;
        cliCommand = guidance.loginCommand;
      } else {
        showCardCheckAgain = true;
      }
    } else if (classified.category === "hosts-disabled") {
      statusTitle = gt`Hosts turned off`;
      statusDescription =
        classified.authDetail ??
        gt`Every ${{ provider: item.label }} host is turned off on this computer.`;
    } else if (classified.category === "needs-token") {
      statusTitle = gt`Ready to configure`;
      statusDescription = gt`${{ provider: item.label }} connects over API without a CLI. Save credentials below to enable it.`;
    } else {
      statusTitle = gt`Could not verify credentials`;
      statusDescription = guidance.supportsInAppCredentials
        ? gt`Checking authentication returned an error. Check again, or replace saved credentials below.`
        : gt`Checking authentication returned an error. Check again after verifying your CLI login on this computer.`;
      diagnosticDetail = classified.authDetail;
      showCardCheckAgain = true;
    }
  }

  return (
    <SettingsScreen
      title={
        definition?.label ??
        gt({ context: "settings page of one source control provider" })`Provider`
      }
      actions={
        environment
          ? [
              {
                accessibilityLabel: gt`Check again`,
                icon: "arrow.clockwise",
                loading: discovery.isPending,
                disabled: discovery.isPending,
                onPress: discovery.refresh,
              },
            ]
          : undefined
      }
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        {!environment || !definition ? (
          <Text className="px-2 text-base text-foreground-muted">
            <T>Connect this environment to change its settings.</T>
          </Text>
        ) : (
          <>
            {(item && classified) || discovery.error !== null ? (
              <SettingsSection
                title={environment.label}
                titleIcon={
                  <EnvironmentMachineSymbol
                    kind={resolveEnvironmentMachineKind(environment.serverConfig)}
                    size={14}
                    tintColorClassName="accent-icon-muted"
                  />
                }
              >
                <View className="gap-3 p-4">
                  {discovery.error !== null ? (
                    <View className="gap-2.5">
                      <View className="rounded-xl border border-danger-border bg-danger px-3 py-2.5">
                        <Text selectable className="text-xs leading-relaxed text-danger-foreground">
                          {discovery.error}
                        </Text>
                      </View>
                      <View className="flex-row justify-end">
                        <Button
                          label={gt`Check again`}
                          tone="secondary"
                          size="compact"
                          loading={discovery.isPending}
                          onPress={discovery.refresh}
                        />
                      </View>
                    </View>
                  ) : null}

                  {item && classified ? (
                    <>
                      <View
                        className={cn(
                          "gap-1.5",
                          discovery.error !== null && "border-t border-foreground/10 pt-3",
                        )}
                      >
                        <View className="flex-row items-center gap-1.5">
                          <ConnectionStatusDot
                            state={dotStateForDetailTone(classified.tone)}
                            pulse={false}
                            size={8}
                          />
                          <Text
                            className={cn(
                              "min-w-0 flex-1 text-base font-t3-semibold",
                              titleClassForDetailTone(classified.tone),
                            )}
                          >
                            {statusTitle}
                          </Text>
                        </View>

                        <Text selectable className="text-sm leading-relaxed text-foreground-muted">
                          {statusDescription}
                        </Text>

                        {classified.version ? (
                          <Text selectable className="font-mono text-xs text-foreground-muted">
                            {classified.version}
                          </Text>
                        ) : null}
                      </View>

                      {cliStepTitle ? (
                        <View className="gap-2.5 border-t border-foreground/10 pt-3">
                          <Text className="text-xs font-t3-semibold text-foreground">
                            {cliStepTitle}
                          </Text>

                          {cliCommand ? (
                            <View className="flex-row items-center justify-between gap-2.5 rounded-2xl border border-border bg-screen px-3 py-2.5">
                              <Text
                                selectable
                                className="min-w-0 flex-1 font-mono text-xs leading-relaxed text-foreground"
                              >
                                {cliCommand}
                              </Text>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={
                                  copiedCommand === cliCommand ? gt`Copied` : gt`Copy command`
                                }
                                onPress={() => copyToClipboard(cliCommand)}
                                className="min-h-8 shrink-0 flex-row items-center gap-1 rounded-xl bg-foreground px-3 py-1.5 active:opacity-75"
                              >
                                <SymbolView
                                  name={copiedCommand === cliCommand ? "checkmark" : "doc.on.doc"}
                                  size={12}
                                  tintColorClassName="accent-screen"
                                />
                                <Text className="text-xs font-t3-medium text-screen">
                                  {copiedCommand === cliCommand ? gt`Copied` : gt`Copy`}
                                </Text>
                              </Pressable>
                            </View>
                          ) : null}

                          {docsUrl || discovery.error === null ? (
                            <View className="flex-row items-center justify-between gap-2">
                              {docsUrl ? (
                                <Button
                                  label={gt`Install docs`}
                                  icon="arrow.up.right"
                                  tone="text"
                                  size="compact"
                                  onPress={() => void tryOpenExternalUrl(docsUrl, "provider-auth")}
                                />
                              ) : (
                                <View />
                              )}
                              {discovery.error === null ? (
                                <Button
                                  label={gt`Check again`}
                                  tone="secondary"
                                  size="compact"
                                  loading={discovery.isPending}
                                  onPress={discovery.refresh}
                                />
                              ) : null}
                            </View>
                          ) : null}
                        </View>
                      ) : null}

                      {diagnosticDetail !== null ||
                      (showCardCheckAgain && discovery.error === null) ? (
                        <View className="gap-2.5 border-t border-foreground/10 pt-3">
                          {diagnosticDetail !== null ? (
                            <View className="rounded-xl border border-danger-border bg-danger px-3 py-2.5">
                              <Text
                                selectable
                                className="font-mono text-xs leading-relaxed text-danger-foreground"
                              >
                                {diagnosticDetail}
                              </Text>
                            </View>
                          ) : null}
                          {showCardCheckAgain && discovery.error === null ? (
                            <View className="flex-row justify-end">
                              <Button
                                label={gt`Check again`}
                                tone="secondary"
                                size="compact"
                                loading={discovery.isPending}
                                onPress={discovery.refresh}
                              />
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                    </>
                  ) : null}
                </View>
              </SettingsSection>
            ) : null}

            {showOfferedPrimary ? offeredSwitchSection : null}

            {appSignIn ? (
              <SettingsSection
                title={gt({ context: "settings section title" })`Sign in`}
                footer={gt`A far higher API rate limit than a personal token or CLI login.`}
              >
                <AppSignInRow
                  environment={environment}
                  label={appSignIn.appName}
                  definition={definition}
                  appSignIn={appSignIn}
                  disabled={disabled}
                />
              </SettingsSection>
            ) : null}

            {!credentials && definition.settings ? (
              <SettingsSection title={gt`Credentials`}>
                <SourceControlHostFieldsForm
                  environment={environment}
                  definition={definition}
                  settings={definition.settings}
                  disabled={disabled}
                  onSaved={discovery.refresh}
                />
              </SettingsSection>
            ) : null}

            {credentials ? (
              <SettingsSection
                title={
                  appSignIn
                    ? gt`Or use your own credentials`
                    : gt({ context: "access token field" })`Token`
                }
              >
                <SourceControlTokenForm
                  environment={environment}
                  definition={definition}
                  credentials={credentials}
                  disabled={disabled}
                  onSaved={discovery.refresh}
                />
              </SettingsSection>
            ) : null}

            {credentials && item?.status === "available" ? (
              <SourceControlAccountSections
                environment={environment}
                definition={definition}
                credentials={credentials}
                auth={item.auth}
                scanning={discovery.isPending}
                managed={
                  isManagedSettingPath(policy, "sourceControlHosts")
                    ? gt`Managed by ${{ organization: policy?.organization }}.`
                    : undefined
                }
                disabled={disabled}
                onScan={discovery.refresh}
              />
            ) : null}

            {showOfferedFallback ? offeredSwitchSection : null}
          </>
        )}
      </ScrollView>
    </SettingsScreen>
  );
}
