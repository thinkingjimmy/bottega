/**
 * [INPUT]: Controlled supervisor clock and the results of independent and managed routes.
 * [OUTPUT]: Regression coverage for complete rounds, recovery, and stale network decisions.
 * [POS]: Exercises the shared supervision policy without a transport or real timers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as TestClock from "effect/testing/TestClock";
import { AVAILABLE_CONNECTION_STATE, type SupervisorConnectionState } from "../connection/model.ts";
import { makeConnectionRecovery, type ConnectionRouteResult } from "./connectionRecovery.ts";

const silent: ConnectionRouteResult = {
  kind: "lan",
  managed: true,
  target: "unknown",
  outcome: "silent",
  stage: "probe",
  checkedAt: 0,
};
const tunnel = { ...silent, kind: "relay" as const };
const connecting: SupervisorConnectionState = {
  ...AVAILABLE_CONNECTION_STATE,
  desired: true,
  phase: "connecting",
  stage: "preparing",
  network: "online",
};
const retry = { ...connecting, phase: "backoff" as const, stage: null, retryAt: 45_000 };

it.effect(
  "requires two full silent rounds and 30 seconds, including when the next retry is later",
  () =>
    Effect.gen(function* () {
      const state = yield* SubscriptionRef.make(connecting);
      const recovery = yield* makeConnectionRecovery(state);
      const push = (next: SupervisorConnectionState) =>
        recovery.decorate(next).pipe(Effect.flatMap((value) => SubscriptionRef.set(state, value)));
      yield* push(connecting);
      recovery.reporter()([silent, tunnel]);
      yield* push(retry);
      yield* TestClock.adjust("18 seconds");
      expect((yield* SubscriptionRef.get(state)).recovery?.issue).toBeNull();
      recovery.reporter()([silent, tunnel]);
      yield* push(retry);
      yield* TestClock.adjust("11999 millis");
      expect((yield* SubscriptionRef.get(state)).recovery?.issue).toBeNull();
      yield* TestClock.adjust("1 millis");
      expect((yield* SubscriptionRef.get(state)).recovery).toMatchObject({
        silentRounds: 2,
        issue: "unreachable",
        startedAt: 0,
        retryAt: 45_000,
      });
      recovery.reporter()([
        silent,
        { ...tunnel, outcome: "failed", target: "matched", stage: "authorization" },
      ]);
      yield* push(retry);
      expect((yield* SubscriptionRef.get(state)).recovery).toMatchObject({
        silentRounds: 0,
        issue: "authorization",
      });
      yield* push({ ...connecting, stage: "synchronizing" });
      expect((yield* SubscriptionRef.get(state)).recovery?.issue).toBe("syncing");
      yield* push(retry);
      expect((yield* SubscriptionRef.get(state)).recovery?.issue).toBeNull();
      yield* push({ ...connecting, phase: "connected", stage: null });
      expect((yield* SubscriptionRef.get(state)).recovery).toMatchObject({
        startedAt: null,
        silentRounds: 0,
        issue: null,
      });
      yield* push(connecting);
      const stale = recovery.reporter();
      recovery.reset();
      yield* push(connecting);
      stale([silent, tunnel]);
      yield* push(retry);
      yield* TestClock.adjust("31 seconds");
      recovery.reporter()([tunnel]);
      yield* push(retry);
      expect((yield* SubscriptionRef.get(state)).recovery).toMatchObject({
        silentRounds: 1,
        issue: null,
      });
      recovery.reporter()([
        { ...silent, managed: false },
        { ...tunnel, outcome: "blocked", stage: "authorization", cause: "remote_control_paused" },
      ]);
      yield* push(retry);
      expect((yield* SubscriptionRef.get(state)).recovery).toMatchObject({
        silentRounds: 2,
        issue: "unreachable",
      });
      recovery.reporter()([]);
      yield* push(retry);
      expect((yield* SubscriptionRef.get(state)).recovery).toMatchObject({
        silentRounds: 0,
        issue: "restricted",
      });
    }),
);
