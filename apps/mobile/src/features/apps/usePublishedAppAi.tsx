/**
 * [INPUT]: A self-published App document and its current native settings.
 * [OUTPUT]: Document-bound calls and the selected account notice for the existing WebView.
 * [POS]: Keeps project App AI available on mobile. Installed bundles never use this host.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import type { AppAiHost } from "@t3tools/client-runtime/bottega/app-bridge";
import { runAppCommand } from "@t3tools/client-runtime/bottega/app-rpc";
import { appSourceKey } from "@t3tools/contracts/bottega";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppAiDocument, AppAiSelections, AppDetail } from "@t3tools/contracts/bottega";
import { useEffect, useRef, useState } from "react";
import { useGT } from "gt-react-native";
import { AppState, View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentCatalog } from "../../connection/catalog";
import { useEnvironmentServerConfig } from "../../state/entities";
import { Button } from "../../components/ui/Button";
import { mobileApps } from "./mobileApps";
import { aiSharing } from "./privacy/aiSharing";

export function usePublishedSelections(
  environmentId: EnvironmentId,
  app: AppDetail,
  active: boolean,
) {
  const { projectId, appId, activationId, snapshotId } = app;
  const allowed = useAtomValue(mobileApps.resolveAiSelections.permissionAtom(environmentId));
  const generation = useAtomValue(environmentCatalog.sessionGenerationAtom(environmentId));
  const config = useEnvironmentServerConfig(active ? environmentId : null);
  const providers = config?.providers ?? [];
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    key: string;
    document: AppAiDocument;
    result?: Extract<AppAiSelections, { status: "ok" }>;
  }>();
  const key =
    active && allowed && activationId && !app.builtIn && !app.manifest.projectFiles
      ? JSON.stringify([
          environmentId,
          generation,
          projectId,
          appId,
          activationId,
          snapshotId,
          attempt,
          config?.settings.textGenerationModelSelection,
          config?.settings.appAiModelSelection,
          config?.settings.appAiModelOverrides[appSourceKey({ projectId, appId })],
          config?.settings.projectSettingsOverrides[projectId]?.providerInstances,
          providers.map((p) => [
            p.instanceId,
            p.driver,
            p.displayName,
            p.enabled,
            p.installed,
            p.availability,
            p.status,
            p.auth,
            p.models,
          ]),
        ])
      : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resolve only for the current document, connection, account and saved preference.
  useEffect(() => {
    if (!key || !activationId) return;
    let current = true;
    const document: AppAiDocument = {
      ref: { kind: "project", projectId, appId },
      version: { activationId, snapshotId, grantRevision: null },
    };
    void runAppCommand(appAtomRegistry, mobileApps.resolveAiSelections, {
      environmentId,
      input: document,
    }).then(
      (result) => {
        if (current)
          setResponse(result.status === "ok" ? { key, document, result } : { key, document });
      },
      () => {
        if (current) setResponse({ key, document });
      },
    );
    return () => {
      current = false;
    };
  }, [key, environmentId, projectId, appId, activationId, snapshotId]);
  const resolved = key && response?.key === key ? response : undefined;
  return {
    resolved,
    providers,
    isPending: !!key && !resolved,
    failed: !!resolved && !resolved.result,
    refresh: () => setAttempt((n) => n + 1),
  };
}

export function usePublishedAppAi(environmentId: EnvironmentId, app: AppDetail, visible: boolean) {
  const gt = useGT();
  const { resolved, failed, refresh } = usePublishedSelections(
    environmentId,
    app,
    visible && !!app.manifest.ai?.functions.length,
  );
  const painted = useRef<string | undefined>(undefined);
  const key = resolved?.key;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A hidden or replaced document loses its proof that the destination notice was laid out.
  useEffect(
    () => () => {
      if (painted.current === key) painted.current = undefined;
    },
    [key],
  );
  if (failed) return { notice: <Button label={gt`Try again`} onPress={refresh} /> };
  if (!resolved?.result) return {};
  const { selections } = resolved.result;
  const host: AppAiHost = {
    document: resolved.document,
    authorize: (binding) =>
      aiSharing.request({
        environmentId,
        projectId: app.projectId,
        app: { projectId: app.projectId, appId: app.appId },
        modelSelection: binding.expectedSelection,
        purpose: "app",
      }),
    selections,
    refresh,
    visible: (target) =>
      visible &&
      AppState.currentState === "active" &&
      (target.reason !== "api_fallback" || painted.current === key),
  };
  const destinations = [
    ...new Set(
      selections
        .filter((s) => s.reason === "api_fallback")
        .map((s) => [s.provider, s.account, s.expectedSelection.model].join(" · ")),
    ),
  ];
  return {
    host,
    notice: destinations.length ? (
      <View
        key={key}
        onLayout={() => {
          painted.current = key;
        }}
        className="px-3 py-2"
      >
        {destinations.map((destination) => (
          <AppText key={destination} className="text-xs text-foreground">
            {destination}
          </AppText>
        ))}
      </View>
    ) : null,
  };
}
