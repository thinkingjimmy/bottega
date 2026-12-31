/**
 * [INPUT]: Live host configuration, Connect identity and the user's explicit iOS choices.
 * [OUTPUT]: A foreground permission request and a noninteractive delivery check.
 * [POS]: Only this device keeps the approvals. No message content enters the store.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import {
  resolveSourceControlWriterModelSelection,
  resolveReviewGuideModelSelection,
} from "@t3tools/shared/serverSettings";
import { uuidv4 } from "../../../lib/uuid";
import * as SecureStore from "expo-secure-store";
import { getMessages, msg } from "gt-react-native";
import * as Dialog from "../../../components/ui/Dialog";
import { appAtomRegistry } from "../../../state/atom-registry";
import { serverEnvironment } from "../../../state/server";
import { environmentThreadShells, environmentThreadDetails } from "../../../state/threads";
import { readCachedCloudAccount } from "../connect/cachedCloudAccount";
import { createSharingGate, sharingScope } from "./aiSharing.logic";
import type { AiRequest, MobileAiSharing } from "./aiSharing";

const key = "bottega.ios.ai-sharing.v1";
const deviceOnly = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const listeners = new Set<() => void>();
const account = () => readCachedCloudAccount()?.accountId ?? "local";
const gate = createSharingGate({
  token: uuidv4,
  read() {
    try {
      const ids: unknown = JSON.parse(SecureStore.getItem(key, deviceOnly) ?? "[]");
      return Array.isArray(ids) &&
        ids.every(
          (grant) =>
            typeof grant?.account === "string" &&
            typeof grant.id === "string" &&
            typeof grant.token === "string",
        )
        ? ids
        : [];
    } catch {
      return [];
    }
  },
  write(ids) {
    SecureStore.setItem(key, JSON.stringify(ids), deviceOnly);
    for (const notify of listeners) notify();
  },
});

function currentScope(request: AiRequest) {
  const { environmentId, threadId, purpose = "conversation" } = request;
  const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
  if (!config) return null;
  const thread =
    threadId && (!request.modelSelection || request.includeQueue)
      ? appAtomRegistry.get(environmentThreadShells.threadShellAtom({ environmentId, threadId }))
      : null;
  const projectId = request.projectId ?? thread?.projectId ?? null;
  const settings = resolveProjectSettings(config.settings, projectId).settings;
  const selection = request.modelSelection ?? thread?.modelSelection;
  if (!selection) return null;
  // API-only text generators are separate from the agent catalog. Disclose the origin, never its credentials.
  const providers = [
    ...config.providers,
    ...Object.entries(settings.textGenerators ?? {}).flatMap(([instanceId, generator]) =>
      generator.enabled
        ? [
            {
              instanceId,
              driver: generator.kind,
              enabled: true,
              installed: true,
              displayName: new URL(generator.baseUrl).origin,
              models: [],
            },
          ]
        : [],
    ),
  ];
  // Sending a particular queued turn can also release the rest of the queue.
  const queue =
    threadId && request.includeQueue
      ? appAtomRegistry.get(environmentThreadDetails.quietThreadAtom({ environmentId, threadId }))
          ?.projection
      : null;
  if (request.includeQueue && !queue) return null;
  const queuedSelections =
    queue?.runs
      .filter((run) => run.status === "queued")
      .map((run) => {
        const message = queue.messages.find((item) => item.id === run.userMessageId);
        const monitor =
          message?.notification?.source.kind === "monitor" &&
          !(message.createdBy === "agent" && message.creationSource === "provider");
        return message?.followsThreadSelection || message?.delegatedCompletion || monitor
          ? selection
          : run.modelSelection;
      }) ?? [];
  const helpers =
    purpose === "conversation" || purpose === "schedule"
      ? [
          settings.textGenerationModelSelection,
          ...(settings.sourceControlWriterModelSelection === null
            ? []
            : [resolveSourceControlWriterModelSelection(settings, config.providers, projectId)]),
        ]
      : [];
  return sharingScope({
    account: account(),
    computer: environmentId,
    label: config.environment.label,
    selection,
    providers,
    purpose: request.appId === undefined ? purpose : JSON.stringify([purpose, request.appId]),
    helpers: [
      ...queuedSelections,
      ...helpers.filter((helper) =>
        providers.some((p) => p.instanceId === helper.instanceId && p.enabled && p.installed),
      ),
    ],
  });
}

export const aiSharing: MobileAiSharing = {
  deferUploads: true,
  reviewModel(environmentId, projectId) {
    const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
    if (!config) return undefined;
    const settings = resolveProjectSettings(config.settings, projectId).settings;
    return resolveReviewGuideModelSelection(settings, config.providers, projectId);
  },
  hasGrants: () => gate.has(account()),
  subscribe(notify) {
    listeners.add(notify);
    return () => listeners.delete(notify);
  },
  async revoke() {
    try {
      gate.revoke(account());
    } catch {
      const m = await getMessages();
      Dialog.alert(m(msg("Could not revoke access. Unlock this device and try again.")));
    }
  },
  receipt(request) {
    return gate.receipt(currentScope(request));
  },
  denial(request, m, queued) {
    const receipt = gate.receipt(currentScope(request));
    return receipt && (!queued || receipt === queued.sharingReceipt)
      ? null
      : m(msg("AI sharing needs your permission. Review the draft and send it again."));
  },
  async request(request) {
    const read = () => currentScope(request);
    const scope = read();
    if (gate.permits(scope)) return true;
    const m = await getMessages();
    if (!scope) {
      Dialog.alert(m(msg("Connect to the computer to verify the AI service before sending.")));
      return false;
    }
    try {
      return await gate.request(
        read,
        ({ computer, services }) =>
          new Promise<boolean>((resolve, reject) => {
            const detail =
              request.purpose === "schedule"
                ? m(
                    msg`${{ computer }} may send the prompt, project files and tool output to these services each time this task runs. Disable the task to stop future runs.`,
                  )
                : request.purpose === "review"
                  ? m(
                      msg`${{ computer }} sends pull request details and relevant code to this service to generate a review guide.`,
                    )
                  : request.purpose === "app"
                    ? m(
                        msg`${{ computer }} sends this app’s input to the service below to generate a response.`,
                      )
                    : m(
                        msg`${{ computer }} may send messages, attachments, project files and command output to these services for replies, tasks, chat titles and branch names.`,
                      );
            void Dialog.confirm({
              title: m(msg("Allow sharing with AI?")),
              message: [
                detail,
                services.join("\n"),
                m(msg("This may include personal data. Revoke access in Settings → About.")),
              ].join("\n\n"),
              confirmText: m(msg("Allow and send")),
              onCancel: () => resolve(false),
              onConfirm: () => resolve(true),
            }).catch(reject);
          }),
      );
    } catch {
      Dialog.alert(m(msg("Could not save your choice. Nothing was sent.")));
      return false;
    }
  },
};
