/**
 * [INPUT]: Thread settings, the selected provider and model, and context usage.
 * [OUTPUT]: Inline permission and usage controls for the Android chat composer.
 * [POS]: Places Android workspace controls beside the shared model picker.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ServerConfig, ServerProvider } from "@t3tools/contracts";
import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { collectProviderUsageLimits } from "@t3tools/shared/usageLimits";
import { useMessages } from "gt-react-native";
import type { ComponentProps } from "react";
import { View } from "react-native";

import { useNowMinuteMs } from "../../../lib/clock";
import type { ModelOption } from "../../../lib/modelOptions";
import { updateComposerDraftSettings } from "../../../state/use-composer-drafts";
import {
  compatibleRuntimeModeForChoices,
  runtimeModeChoicesForSupportedModes,
  withManagedRuntimeModeLimits,
} from "../../threads/thread-settings-options";
import { ComposerRuntimeControl } from "./AndroidComposerChoices";
import { ComposerUsageRing } from "./ComposerUsageRing";

export function AndroidThreadComposerControls(props: {
  readonly thread: Pick<EnvironmentThreadShell, "modelSelection" | "runtimeMode">;
  readonly serverConfig: ServerConfig | null;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string | null;
  readonly usage: Pick<
    ComponentProps<typeof ComposerUsageRing>,
    "contextWindow" | "isCompacting" | "onCompact"
  > | null;
  readonly settingsKey: string;
  readonly modelOption: ModelOption | null;
  readonly provider: ServerProvider | null;
  readonly expanded: boolean;
  readonly size: "regular" | "large";
  readonly disabled: boolean;
  readonly offersUsageLimits: boolean;
}) {
  const messages = useMessages();
  const { provider, serverConfig, thread, usage } = props;
  const selection = thread.modelSelection;
  const now = useNowMinuteMs(!!usage && props.offersUsageLimits);
  const choices = withManagedRuntimeModeLimits(
    runtimeModeChoicesForSupportedModes(props.modelOption?.supportedRuntimeModes),
    [serverConfig?.managedPolicy],
    messages,
  );
  return (
    <>
      <View className={props.expanded ? "min-w-[44px] shrink" : "shrink-0"}>
        <ComposerRuntimeControl
          mode={compatibleRuntimeModeForChoices(thread.runtimeMode, choices)}
          choices={choices}
          disabled={props.disabled}
          iconOnly={!props.expanded}
          showChevron={props.expanded}
          onSelect={(runtimeMode) =>
            updateComposerDraftSettings(props.settingsKey, { runtimeMode })
          }
        />
      </View>
      {usage && (
        <ComposerUsageRing
          size={props.size}
          contextWindow={usage.contextWindow}
          report={
            props.offersUsageLimits
              ? collectProviderUsageLimits(
                  selection.instanceId,
                  serverConfig?.providers ?? [],
                  serverConfig?.usageLimitSources ?? [],
                  now,
                  selection.model,
                )
              : null
          }
          agent={
            provider
              ? {
                  instanceId: provider.instanceId,
                  driver: provider.driver,
                  label: resolveProviderInstanceDisplayName(provider),
                }
              : null
          }
          environmentId={props.environmentId}
          environmentLabel={props.environmentLabel ?? BOTTEGA_NAME}
          isCompacting={usage.isCompacting}
          onCompact={
            provider?.slashCommands.some((command) => command.name === "compact")
              ? usage.onCompact
              : null
          }
        />
      )}
    </>
  );
}
