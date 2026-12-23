/**
 * [INPUT]: The live context and compact action from the composer that opened the sheet.
 * [OUTPUT]: A presentation-scoped subscription, addressed by a serializable route ID.
 * [POS]: Connects the iOS form sheet to its originating thread or queued draft.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ProviderThreadId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Atom from "effect/reactivity/Atom";
import { use, useLayoutEffect } from "react";

export type AgentSheetRoute = { readonly sessionId: string };
export type AgentSheetPresentation = {
  readonly route?: AgentSheetRoute | undefined;
  readonly contextWindow?: ContextWindowSnapshot | null;
  readonly conversation?:
    | {
        readonly threadId: ThreadId;
        readonly providerThreadId: ProviderThreadId;
        readonly instanceId: ProviderInstanceId;
        readonly hasSession: boolean;
        readonly activeRunId: string | null;
      }
    | undefined;
};

type ComposerContext = {
  readonly onCompact: (() => void) | null;
  readonly isCompacting: boolean;
};
const sessions = Atom.family((_sessionId: string) => Atom.make<ComposerContext | null>(null));

export function useComposerAgentSession(
  id: string,
  active: boolean,
  context: ComposerContext | null,
) {
  const registry = use(RegistryContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep native route params serializable and scope the live action to this presentation
  useLayoutEffect(() => {
    if (active) registry.set(sessions(id), context);
  }, [active, context, id, registry]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a dismissed sheet must release its originating composer's action
  useLayoutEffect(() => {
    if (!active) return;
    const atom = sessions(id);
    const release = registry.mount(atom);
    return () => {
      registry.set(atom, null);
      release();
    };
  }, [active, id, registry]);
}

export function useAgentSheetContext(route: AgentSheetRoute | undefined) {
  return useAtomValue(sessions(route?.sessionId ?? ""));
}
