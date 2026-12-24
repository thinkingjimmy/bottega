/**
 * [INPUT]: A pull request target and requested section ("overview" | "activity") from an inline PR card.
 * [OUTPUT]: One-shot section navigation requests consumed by PullRequestRouteScreen on mount or reuse.
 * [POS]: Coordinates tab selection for mobile PR cards without expanding inherited navigation param types.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, useEffectEvent } from "react";

import { appAtomRegistry } from "../../../state/atom-registry";

export type PullRequestSectionTarget = "overview" | "activity";

interface PullRequestSectionKeyInput {
  readonly environmentId: string;
  readonly projectId: string;
  readonly repository: string;
  readonly number: number;
}

interface PullRequestSectionIntent {
  readonly key: string;
  readonly section: PullRequestSectionTarget;
  readonly nonce: number;
}

const pullRequestSectionIntentAtom = Atom.make<PullRequestSectionIntent | null>(null).pipe(
  Atom.keepAlive,
);

let nextIntentNonce = 0;

function sectionIntentKey(target: PullRequestSectionKeyInput): string {
  return `${target.environmentId}:${target.projectId}:${target.repository.toLowerCase()}#${target.number}`;
}

export function requestPullRequestSection(
  target: PullRequestSectionKeyInput,
  section: PullRequestSectionTarget,
): void {
  appAtomRegistry.set(pullRequestSectionIntentAtom, {
    key: sectionIntentKey(target),
    section,
    nonce: ++nextIntentNonce,
  });
}

export function peekPullRequestSectionIntent(
  target: PullRequestSectionKeyInput,
): PullRequestSectionTarget | null {
  const current = appAtomRegistry.get(pullRequestSectionIntentAtom);
  return current !== null && current.key === sectionIntentKey(target) ? current.section : null;
}

export function usePullRequestSectionIntent(
  target: PullRequestSectionKeyInput,
  onSelectSection: (section: PullRequestSectionTarget) => void,
): void {
  const intent = useAtomValue(pullRequestSectionIntentAtom);
  const key = sectionIntentKey(target);
  const matching = intent !== null && intent.key === key ? intent : null;

  const apply = useEffectEvent((request: PullRequestSectionIntent) => {
    const current = appAtomRegistry.get(pullRequestSectionIntentAtom);
    if (current?.nonce === request.nonce) {
      appAtomRegistry.set(pullRequestSectionIntentAtom, null);
    }
    onSelectSection(request.section);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- consumes one-shot section navigation requests from inline message PR cards
  useEffect(() => {
    if (matching !== null) apply(matching);
  }, [matching]);
}
