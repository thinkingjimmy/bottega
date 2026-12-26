/**
 * [INPUT]: The active settings scope, text generation targets, and the composer model picker.
 * [OUTPUT]: TextGenerationModelSetting with one control for the model and its options, plus optional sibling rows in the Text generation section.
 * [POS]: The text generation section of Threads settings.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { useNavigate } from "@tanstack/react-router";
import * as Equal from "effect/Equal";
import { T, useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import {
  ComposerEffortColumn,
  ComposerPickerFooter,
  describeComposerEffort,
} from "~/components/chat/ComposerModelEffort";
import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import type { TraitsSelectionInput } from "~/components/chat/TraitsPicker";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingsRow,
  SettingsSection,
  SettingResetButton,
} from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import { useSettingsScope } from "~/components/settings/SettingsScopeContext";
import { useScopedModelDisabledReason } from "~/components/settings/useScopedModelAvailability";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { toastManager } from "~/components/ui/toast";
import {
  getTextGenerationModelOptionsByInstance,
  resolveAppModelSelectionState,
  selectsPlanAgent,
} from "~/modelSelection";
import { useEnvironmentProvidersIgnoringCheckedAt } from "~/state/environments";
import { EMPTY_SERVER_PROVIDERS } from "~/state/server";
import { useTextGenerationTargets } from "~/textGenerators";

export function TextGenerationModelSetting({ children }: { readonly children?: ReactNode }) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const { environment, connectedEnvironments, target, configPending } = useSettingsScope();
  const mixed = useScopedSettingsMixed(["textGenerationModelSelection"]);
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const environmentId = environment?.environmentId ?? null;
  const serverProviders =
    (environment?.serverConfig
      ? providersByEnvironment.get(environment.environmentId)
      : undefined) ?? EMPTY_SERVER_PROVIDERS;
  const { providers, entries } = useTextGenerationTargets({
    environmentId,
    settings,
    providers: serverProviders.filter((provider) => provider.supportsTextGeneration !== false),
    projectId: target?.projectId ?? null,
    selections: [settings.textGenerationModelSelection],
  });
  const selection = resolveAppModelSelectionState(settings, providers, entries);
  const { instanceId, model, options } = selection;
  const entry = entries.find((candidate) => candidate.instanceId === instanceId);
  const modelOptionsByInstance = getTextGenerationModelOptionsByInstance(
    settings,
    providers,
    instanceId,
    model,
  );
  const getModelDisabledReason = useScopedModelDisabledReason(
    "textGenerationModelSelection",
    settings,
    entries,
  );
  const connected = connectedEnvironments.length > 0;
  const hasProvider = entries.some((candidate) => candidate.enabled && candidate.isAvailable);
  const defaultSelection = DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection;
  const canReset =
    connected && !Equal.equals(settings.textGenerationModelSelection ?? null, defaultSelection);

  const saveSelection = (nextSelection: ModelSelection) => {
    updateSettings({
      textGenerationModelSelection: resolveAppModelSelectionState(
        { ...settings, textGenerationModelSelection: nextSelection },
        providers,
        entries,
      ),
    });
  };

  const selectModel = (nextInstanceId: ProviderInstanceId, nextModel: string) => {
    const reason = getModelDisabledReason(nextInstanceId, nextModel);
    if (reason) {
      toastManager.add({
        type: "error",
        title: gt`Text generation model not saved`,
        description: reason,
      });
      return;
    }
    saveSelection(pickModelSelection(selection, nextInstanceId, nextModel));
  };

  const traits: TraitsSelectionInput | null = entry
    ? {
        provider: entry.driverKind,
        instanceId,
        models: entry.models,
        model,
        modelOptions: options,
        allowPromptInjectedEffort: false,
        includePlanAgent: selectsPlanAgent(options),
        onModelOptionsChange: (nextOptions) =>
          saveSelection(createModelSelection(instanceId, model, nextOptions)),
      }
    : null;
  const effort = describeComposerEffort(
    mixed ? null : traits,
    settings.effortDisplay,
    "sm",
    messages,
  );

  return (
    <SettingsSection id="text-generation" title={gt`Text generation`}>
      <SettingsRow
        serverScoped
        settingKeys={["textGenerationModelSelection"]}
        {...setting("text-generation-model")}
        description={gt`For thread titles and other generated text. Source control has its own setting. Text generators from Providers also appear here.`}
        resetAction={
          canReset ? (
            <SettingResetButton
              ariaLabel={gt`Reset text generation model to default`}
              onClick={() => updateSettings({ textGenerationModelSelection: defaultSelection })}
            />
          ) : null
        }
        control={
          !connected ? (
            <span className="text-sm text-muted-foreground">
              {configPending ? (
                <T>Loading…</T>
              ) : (
                <T>Connect an environment to choose its text generation model.</T>
              )}
            </span>
          ) : !hasProvider ? (
            <span className="text-sm text-muted-foreground">
              <T>No text generation providers available.</T>
            </span>
          ) : (
            <ProviderModelPicker
              environmentId={environmentId}
              activeInstanceId={instanceId}
              model={model}
              lockedProvider={null}
              instanceEntries={entries}
              modelOptionsByInstance={modelOptionsByInstance}
              popupAlign="end"
              triggerClassName={`${SETTINGS_PICKER_TRIGGER_CLASSNAME} max-w-full shrink`}
              showChevron
              {...(mixed ? { triggerLabel: gt`Mixed` } : {})}
              triggerSuffix={effort.suffix}
              triggerDetail={effort.detail}
              effortColumn={<ComposerEffortColumn traits={traits} />}
              footer={<ComposerPickerFooter traits={traits} />}
              getModelDisabledReason={getModelDisabledReason}
              {...(environmentId
                ? {
                    onOpenProviderSetup: (instanceId: ProviderInstanceId) => {
                      void navigate({
                        to: "/settings/providers",
                        search: { environmentId, instanceId },
                      });
                    },
                  }
                : {})}
              onInstanceModelChange={selectModel}
            />
          )
        }
      />
      {children}
    </SettingsSection>
  );
}
