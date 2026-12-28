/**
 * [INPUT]: A verified source and the host's list of executable Agent models and options.
 * [OUTPUT]: One model selector and reset action for both App execution paths.
 * [POS]: Reuses the composer picker without exposing account identifiers to the App.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppAiChoices, AppAiTarget } from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerProvider } from "@t3tools/contracts/server";
import { createModelSelection } from "@t3tools/shared/model";
import { T, useGT, useMessages } from "gt-react";
import { useContext, useState } from "react";
import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import {
  ComposerEffortColumn,
  ComposerPickerFooter,
  describeComposerEffort,
} from "~/components/chat/ComposerModelEffort";
import type { TraitsSelectionInput } from "~/components/chat/TraitsPicker";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingResetButton,
} from "~/components/settings/settingsLayout";
import { providerInstanceEntriesFor } from "~/providerInstances";
import { useAiSelections } from "../AppAiAccess";
import { runAppCommand, saveAppAiSettings } from "../appRpc";

function pickerProviders(providers: readonly ServerProvider[], choices: AppAiChoices) {
  return providers.flatMap((p) => {
    const models = p.models.flatMap((model) => {
      const allowed = choices.find((c) => c.instanceId === p.instanceId && c.model === model.slug);
      return allowed
        ? [{ ...model, capabilities: { optionDescriptors: allowed.descriptors } }]
        : [];
    });
    return models.length ? [{ ...p, models }] : [];
  });
}

export function AppAiModelChoice({
  environmentId,
  target,
}: {
  environmentId: EnvironmentId;
  target: AppAiTarget;
}) {
  const registry = useContext(RegistryContext);
  const { data, previous, refresh, providers, settings, pending } = useAiSelections(
    environmentId,
    target,
  );
  const canSave = useAtomValue(saveAppAiSettings.permissionAtom(environmentId));
  const [state, setState] = useState<"saving" | "failed">();
  const disabled = !canSave || !data || state === "saving";
  function save(next: ModelSelection | null) {
    if (disabled) return;
    setState("saving");
    void runAppCommand(registry, saveAppAiSettings, {
      environmentId,
      input: { ...target, settings: { aiModelSelection: next } },
    }).then(
      () => {
        setState(undefined);
        refresh();
      },
      () => setState("failed"),
    );
  }
  return (
    <AppAiPicker
      environmentId={environmentId}
      target={target}
      settings={settings}
      data={data ?? (pending ? previous : undefined)}
      providers={providers}
      save={save}
      disabled={disabled}
      pending={pending}
      failed={state === "failed"}
    />
  );
}

export function AppAiPicker({
  environmentId,
  target,
  settings,
  data,
  providers,
  save,
  disabled,
  pending,
  failed,
}: Pick<ReturnType<typeof useAiSelections>, "providers" | "data" | "settings" | "pending"> & {
  environmentId: EnvironmentId;
  target: AppAiTarget;
  save: (next: ModelSelection | null) => void;
  disabled: boolean;
  failed: boolean;
}) {
  const gt = useGT(),
    messages = useMessages();
  const projectId = "ref" in target ? target.ref.projectId : target.projectId;
  const choices = data?.choices ?? [];
  const entries = providerInstanceEntriesFor(
    pickerProviders(providers, choices),
    settings,
    projectId,
  );
  const selection = data?.aiModelSelection;
  const current = selection ?? data?.selections[0]?.expectedSelection ?? choices[0];
  const entry = entries.find(
    (e) => e.instanceId === current?.instanceId && e.models.some((m) => m.slug === current?.model),
  );
  const traits: TraitsSelectionInput | null =
    entry && selection
      ? {
          provider: entry.driverKind,
          instanceId: selection.instanceId,
          model: selection.model,
          models: entry.models,
          modelOptions: selection.options,
          allowPromptInjectedEffort: false,
          includePlanAgent: false,
          onModelOptionsChange: (options) =>
            save(createModelSelection(selection.instanceId, selection.model, options)),
        }
      : null;
  const effort = describeComposerEffort(traits, settings.effortDisplay, "sm", messages);
  const initial = entry && current ? current : choices[0];
  return (
    <section className="min-w-0 space-y-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="shrink-0 font-medium">
          <T>Agent model</T>
        </h3>
        {selection ? (
          <SettingResetButton
            ariaLabel={gt`Reset to automatic`}
            onClick={() => save(null)}
            disabled={disabled}
          />
        ) : null}
      </div>
      {initial && entries.length ? (
        <ProviderModelPicker
          environmentId={environmentId}
          activeInstanceId={initial.instanceId}
          model={initial.model}
          lockedProvider={null}
          instanceEntries={entries}
          modelOptionsByInstance={new Map(entries.map((e) => [e.instanceId, e.models]))}
          popupAlign="end"
          triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME + " max-w-full"}
          showChevron
          disabled={disabled}
          {...(!selection
            ? { triggerLabel: gt`Automatic` }
            : !entry
              ? { triggerLabel: gt`Unavailable model` }
              : {})}
          triggerSuffix={effort.suffix}
          triggerDetail={effort.detail}
          effortColumn={<ComposerEffortColumn traits={traits} />}
          footer={<ComposerPickerFooter traits={traits} />}
          onInstanceModelChange={(id, model) => {
            const choice = choices.find((c) => c.instanceId === id && c.model === model);
            if (!choice) return;
            const kept = selection?.options?.filter((o) =>
              choice.descriptors.some(
                (d) =>
                  d.id === o.id &&
                  (d.type === "boolean"
                    ? typeof o.value === "boolean"
                    : d.options.some((v) => v.id === o.value)),
              ),
            );
            save(createModelSelection(id, model, kept));
          }}
        />
      ) : null}
      {!pending &&
      (!entries.length ||
        (selection && !entry) ||
        (!data?.selections.length && "ref" in target)) ? (
        <p className="text-xs text-muted-foreground">
          <T>Choose an available Agent or reset to automatic.</T>
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-xs text-destructive">
          <T>Could not save the App model.</T>
        </p>
      ) : null}
    </section>
  );
}
