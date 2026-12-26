import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  saveUsageAccess,
  type UsageAccessPrompt,
  usageAccessPromptKey,
  usageAccessReadsLabel,
} from "@t3tools/client-runtime/state/usage-access";
import { useAtomValue } from "@effect/atom-react";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { ProviderIcon } from "../../components/ProviderIcon";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { ThemedSwitch } from "../../components/ui/ThemedSwitch";

import { appAtomRegistry } from "../../state/atom-registry";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProblemRow } from "../settings/components/ProblemRow";
import { SettingsSection } from "../settings/components/SettingsSection";

/** Asks before Bottega reads an agent's usage files or sign-in. It stays until every agent is answered. */
// bottega: onAnswered lets the composer's usage panel return once the answer is saved.
// bottega: Keep per-environment consent sections and switches (matching web) rather than collapsing across machines.
export function UsageAccessCard({
  prompts,
  onAnswered,
}: {
  readonly prompts: readonly UsageAccessPrompt[];
  readonly onAnswered?: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const mutateProviderInstance = useAtomCommand(serverEnvironment.mutateProviderInstance, {
    reportFailure: false,
    reportDefect: false,
  });
  const providersByEnvironment = useAtomValue(environmentPresentations.providersByEnvironmentAtom);
  const [declined, setDeclined] = useState<ReadonlySet<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const environments = [...new Set(prompts.map((prompt) => prompt.environmentId))];
  const multipleEnvironments = environments.length > 1;
  const noneAllowed = prompts.every((prompt) => declined.has(usageAccessPromptKey(prompt)));

  const setAllowed = (prompt: UsageAccessPrompt, allow: boolean) =>
    setDeclined((current) => {
      const next = new Set(current);
      const key = usageAccessPromptKey(prompt);
      if (allow) next.delete(key);
      else next.add(key);
      return next;
    });
  const answer = async (allowSelected: boolean) => {
    setSaving(true);
    setError(null);
    const failure = await saveUsageAccess(
      prompts,
      (prompt) => allowSelected && !declined.has(usageAccessPromptKey(prompt)),
      (environmentId) => appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId)),
      mutateProviderInstance,
    );
    setSaving(false);
    if (failure === null) {
      onAnswered?.();
      return;
    }
    const { cause } = failure;
    setError(
      cause instanceof Error
        ? (errorDisplayMessage(cause, messages) ?? cause.message)
        : gt`The environment's settings haven't loaded yet.`,
    );
  };

  return (
    <View>
      <EmptyState
        variant="plain"
        title={gt`Show agent usage?`}
        detail={gt`Bottega reads these from each agent, system-wide. Pick which agents to allow.`}
      />
      <View className="gap-5">
        {environments.map((environmentId, index) => {
          const group = prompts.filter((prompt) => prompt.environmentId === environmentId);
          const isLast = index === environments.length - 1;
          return (
            <SettingsSection
              key={environmentId}
              separated
              title={multipleEnvironments ? group[0]?.environmentLabel : undefined}
              footer={isLast ? gt`You can change this in Settings → Providers.` : undefined}
            >
              {group.map((prompt) => {
                const key = usageAccessPromptKey(prompt);
                const snapshot = providersByEnvironment
                  .get(prompt.environmentId)
                  ?.find((provider) => provider.instanceId === prompt.instanceId);
                const label = resolveProviderInstanceDisplayName(
                  snapshot ?? { driver: prompt.driver, instanceId: prompt.instanceId },
                );
                return (
                  <ListRowLayout
                    key={key}
                    leading={
                      <ProviderIcon
                        provider={prompt.driver}
                        iconUrl={snapshot?.iconUrl}
                        size={20}
                      />
                    }
                    label={label}
                    description={usageAccessReadsLabel(prompt.driver, messages)}
                    oneLine
                    disabled={saving}
                    accessory={
                      <ThemedSwitch
                        accessibilityLabel={
                          multipleEnvironments ? [label, prompt.environmentLabel].join(", ") : label
                        }
                        disabled={saving}
                        style={{ alignSelf: "center" }}
                        value={!declined.has(key)}
                        onValueChange={(allow) => setAllowed(prompt, allow)}
                      />
                    }
                  />
                );
              })}
            </SettingsSection>
          );
        })}
        {error === null ? null : (
          <SettingsSection>
            <ProblemRow title={gt`Could not save usage access`} reason={error} />
          </SettingsSection>
        )}
        <View className="flex-row gap-2.5">
          <View className="min-w-0 flex-1">
            <Button
              label={gt`Don't allow`}
              fullWidth
              disabled={saving}
              onPress={() => void answer(false)}
            />
          </View>
          <View className="min-w-0 flex-1">
            <Button
              label={gt`Allow`}
              tone="primary"
              fullWidth
              loading={saving}
              disabled={noneAllowed}
              onPress={() => void answer(true)}
            />
          </View>
        </View>
      </View>
    </View>
  );
}
