/**
 * [INPUT]: A temp file path and simulated server restarts reloading PendingDesignOptionsStore.
 * [OUTPUT]: Verifies Space Design options and thread bindings persist across restarts and invalidate cleanly.
 * [POS]: Unit tests for PendingDesignOptionsStore durability and ownership scoping.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Tests atomic file persistence in a temp directory.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { makePendingDesignOptionsStore } from "./PendingDesignOptionsStore.ts";

describe("PendingDesignOptionsStore", () => {
  it.effect(
    "persists options and thread bindings across restarts, invalidates on ownership handoff, and clears on consume",
    () =>
      Effect.gen(function* () {
        const dir = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-pending-design-")),
        );
        const filePath = NodePath.join(dir, "open-artifact", "pending-design-options.json");
        try {
          const artifactId = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f1");
          const firstThread = ThreadId.make("thread-1");
          const secondThread = ThreadId.make("thread-2");

          // Save before restart, then reload a brand-new store instance.
          const beforeRestart = yield* makePendingDesignOptionsStore(filePath);
          yield* beforeRestart.save(artifactId, { mode: "ui-journey", style: "stripe" });

          const afterFirstRestart = yield* makePendingDesignOptionsStore(filePath);
          expect(yield* afterFirstRestart.peekEntry(artifactId, firstThread)).toEqual({
            artifactType: "design",
            options: {
              mode: "ui-journey",
              style: "stripe",
            },
          });

          // Bind to the first adopted thread and reload again.
          yield* afterFirstRestart.bindOrInvalidate(artifactId, firstThread);
          const afterSecondRestart = yield* makePendingDesignOptionsStore(filePath);
          expect(yield* afterSecondRestart.peekEntry(artifactId, firstThread)).toEqual({
            artifactType: "design",
            options: {
              mode: "ui-journey",
              style: "stripe",
            },
          });

          // Ownership change to a different thread invalidates and persists the removal.
          yield* afterSecondRestart.bindOrInvalidate(artifactId, secondThread);
          const afterHandoffRestart = yield* makePendingDesignOptionsStore(filePath);
          expect(yield* afterHandoffRestart.peekEntry(artifactId, firstThread)).toBeUndefined();
          expect(yield* afterHandoffRestart.peekEntry(artifactId, secondThread)).toBeUndefined();

          // Re-save slides entry with designSystemId and verify peekEntry preserves artifactType across restart.
          const designSystemId = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f9");
          yield* afterHandoffRestart.save(artifactId, { designSystemId }, "slides");
          const afterSlidesRestart = yield* makePendingDesignOptionsStore(filePath);
          expect(yield* afterSlidesRestart.peekEntry(artifactId, firstThread)).toEqual({
            artifactType: "slides",
            options: { designSystemId },
          });

          // Re-save and consume persists removal across restart.
          yield* afterSlidesRestart.save(artifactId, { style: "apple" });
          yield* afterSlidesRestart.consume(artifactId);
          const afterConsumeRestart = yield* makePendingDesignOptionsStore(filePath);
          expect(yield* afterConsumeRestart.peekEntry(artifactId, firstThread)).toBeUndefined();
        } finally {
          yield* Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true }));
        }
      }),
  );

  it.effect("recovers cleanly when the persisted file is corrupt JSON", () =>
    Effect.gen(function* () {
      const dir = yield* Effect.promise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-pending-design-corrupt-")),
      );
      const filePath = NodePath.join(dir, "pending-design-options.json");
      try {
        yield* Effect.promise(() => NodeFSP.writeFile(filePath, "{not-json", "utf8"));
        const store = yield* makePendingDesignOptionsStore(filePath);
        const artifactId = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f2");
        expect(yield* store.peekEntry(artifactId, ThreadId.make("thread-1"))).toBeUndefined();
      } finally {
        yield* Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true }));
      }
    }),
  );
});
