// oxlint-disable effecttsgo/node-builtin-import -- vitest loads this sequencer from the config,
// outside any Effect runtime, and only needs path.relative.
import * as NodePath from "node:path";

import { BaseSequencer, type TestSpecification } from "vite-plus/test/node";

// bottega: Durations from Bottega's CI runners come before upstream's.
import { withCiShardWeights } from "../bottega/ciShardWeights.ts";
import shardWeights from "./shardWeights.json" with { type: "json" };

// Use the recorded median for new files.
const UNRECORDED_FILE_SECONDS = 0.6;

// bottega: See the import above.
const recordedSeconds: Readonly<Record<string, number>> = withCiShardWeights(shardWeights);

// Include import time (~1/3 of CI shards) in weights; derive identical splits so each file runs once.
export class WeightedShardSequencer extends BaseSequencer {
  override async shard(files: TestSpecification[]) {
    const { index, count } = this.ctx.config.shard ?? { index: 1, count: 1 };
    const weighted = files
      .map((spec) => {
        const key = NodePath.relative(this.ctx.config.root, spec.moduleId).replaceAll("\\", "/");
        return { spec, key, seconds: recordedSeconds[key] ?? UNRECORDED_FILE_SECONDS };
      })
      .toSorted((a, b) => b.seconds - a.seconds || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

    const loads = Array.from({ length: count }, () => 0);
    const picked: TestSpecification[] = [];
    for (const file of weighted) {
      const least = Math.min(...loads);
      const lightest = loads.indexOf(least);
      loads[lightest] = least + file.seconds;
      if (lightest === index - 1) picked.push(file.spec);
    }
    return picked;
  }
}
