/**
 * [INPUT]: The scoped provider inventory, shared App AI eligibility rules, and model selection.
 * [OUTPUT]: The provider selector used by host and per-App AI settings.
 * [POS]: Keeps App AI settings limited to established text-generation channels.
 * [PROTOCOL]: Update this header when making changes.
 */

import { appAiModelOptions } from "@t3tools/client-runtime/bottega/app-rpc";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { T, useGT } from "gt-react";
import { useId } from "react";
import { Label } from "~/components/ui/label";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { useEnvironmentProviders } from "~/state/environments";

const valueFor = (selection: ModelSelection) =>
  JSON.stringify([selection.instanceId, selection.model]);

export function AppAiModelChoice({
  environmentId,
  selection,
  label,
  follow,
  disabled,
  update,
}: {
  environmentId: EnvironmentId;
  selection: ModelSelection | null;
  label: string;
  follow: string;
  disabled: boolean;
  update: (selection: ModelSelection | null) => void | Promise<void>;
}) {
  const id = useId();
  const gt = useGT();
  const options = appAiModelOptions(useEnvironmentProviders().get(environmentId) ?? []);
  const value = selection ? valueFor(selection) : "";
  const known = value === "" || options.some((option) => valueFor(option.selection) === value);
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        value={value}
        disabled={disabled || (!options.length && !selection)}
        className="min-w-0 rounded-md border border-border bg-background p-2 text-sm"
        onChange={(event) => {
          const selected = options.find(
            (option) => valueFor(option.selection) === event.currentTarget.value,
          );
          void update(selected?.selection ?? null);
        }}
      >
        <option value="">{follow}</option>
        {!known ? (
          <option value={value} disabled>
            {gt`Unavailable model`}
          </option>
        ) : null}
        {options.map((option) => (
          <option value={valueFor(option.selection)} key={valueFor(option.selection)}>
            {option.group} · {option.label}
          </option>
        ))}
      </select>
      {!options.length ? (
        <p className="text-xs text-muted-foreground">
          <T>No available providers support app AI calls.</T>
        </p>
      ) : null}
    </div>
  );
}

export function GlobalAppAiSetting({
  environmentId,
  readOnly,
}: {
  environmentId: EnvironmentId;
  readOnly: boolean;
}) {
  const gt = useGT();
  const settings = useEnvironmentSettings(environmentId);
  const update = useUpdateEnvironmentSettings(environmentId);
  return (
    <SettingsRow
      title={gt`App AI calls`}
      description={gt`Choose the agent and model used for AI functions in your apps.`}
      control={
        <AppAiModelChoice
          environmentId={environmentId}
          selection={settings.appAiModelSelection}
          label={gt`Default app AI model`}
          follow={gt`Use text generation setting`}
          disabled={readOnly}
          update={(selection) => {
            update({ appAiModelSelection: selection });
          }}
        />
      }
    />
  );
}
