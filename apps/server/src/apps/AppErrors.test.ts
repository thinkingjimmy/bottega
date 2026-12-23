/**
 * [INPUT]: makeAppErrors with a fixed project and App reference.
 * [OUTPUT]: Checks error deduplication, rate limiting, history caps, ignore and clear.
 * [POS]: The unit test for AppErrors.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { makeAppErrors } from "./AppErrors.ts";

const ref = { projectId: ProjectId.make("expenses-project"), appId: "expenses" };
const report = (message: string, at = "2026-01-01T00:00:00.000Z") =>
  ({ kind: "exception", message, at }) as const;

it("deduplicates the same error within five seconds but accepts it again later", () => {
  const errors = makeAppErrors();
  expect(errors.report(ref, report("boom"), [], 1_000)).toBe(true);
  expect(errors.report(ref, report("boom"), [], 3_000)).toBe(false);
  expect(errors.report(ref, report("different"), [], 4_000)).toBe(true);
  expect(errors.report(ref, report("boom"), [], 7_000)).toBe(true);
  expect(errors.get(ref).errors.map(({ message }) => message)).toEqual([
    "boom",
    "different",
    "boom",
  ]);
});

it("accepts no more than twenty errors in one minute", () => {
  const errors = makeAppErrors();
  let accepted = 0;
  for (let index = 0; index < 25; index++)
    if (errors.report(ref, report(`failure ${index}`), [], index * 2_000)) accepted++;
  expect(accepted).toBe(20);
  expect(errors.report(ref, report("late failure"), [], 61_001)).toBe(true);
});

it("keeps at most fifty errors with the newest first, and forgets them on ignore and clear", () => {
  const errors = makeAppErrors();
  for (let index = 0; index < 55; index++)
    errors.report(ref, report(`failure ${index}`), [], 100_000 + index * 61_000);
  const listed = errors.get(ref).errors;
  expect(listed).toHaveLength(50);
  expect(listed[0]?.message).toBe("failure 54");

  errors.ignore(ref);
  expect(errors.get(ref).errors).toEqual([]);

  errors.report(ref, report("after ignore"), [], 500_000);
  expect(errors.get(ref).errors).toHaveLength(1);
  errors.clear(ref);
  expect(errors.get(ref).errors).toEqual([]);
});

it("records the calls that led to the newest error and keeps histories apart per App", () => {
  const errors = makeAppErrors();
  const calls = [{ method: "entries.insert", ok: false, at: "2026-01-01T00:00:00.000Z" }] as never;
  errors.report(ref, report("write failed"), calls, 1_000);
  errors.report({ ...ref, appId: "other" }, report("other app"), [], 1_000);
  expect(errors.get(ref).recentCalls).toEqual(calls);
  expect(errors.get(ref).errors).toHaveLength(1);
  expect(errors.get({ ...ref, appId: "other" }).errors).toHaveLength(1);
});
