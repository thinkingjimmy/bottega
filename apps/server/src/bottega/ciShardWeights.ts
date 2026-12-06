/**
 * [INPUT]: `ciShardWeights.json`, which `scripts/ci-shard-weights.ts` writes from the logs of Bottega's CI runs.
 * [OUTPUT]: `withCiShardWeights`, which puts those durations over a set of recorded ones.
 * [POS]: Lets the inherited shard sequencer split the server tests by how long each file takes on Bottega's CI runners.
 * [PROTOCOL]: Update this header when making changes.
 */
import ciShardWeights from "./ciShardWeights.json" with { type: "json" };

// Upstream records on faster runners, so its durations only stand in for a file that Bottega has not recorded.
export const withCiShardWeights = (
  recorded: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> => ({ ...recorded, ...ciShardWeights });
