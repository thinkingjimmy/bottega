/**
 * [INPUT]: Runtime reports, a failed interaction, and the evidence from the two check passes.
 * [OUTPUT]: Checks the finding severity and publication decision.
 * [POS]: Unit tests for App check reports.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppCheckResult } from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";
import {
  appCheckReport,
  interactionFinding,
  missingCheckStepsFinding,
  runtimeFinding,
} from "./report.ts";

it("keeps console messages as warnings and records failures from the empty pass", () => {
  expect(runtimeFinding({ kind: "console", message: "No accounts loaded" }, false)).toEqual({
    level: "warning",
    message: "No accounts loaded",
  });
  for (const kind of ["exception", "rejection", "sdk"] as const) {
    expect(runtimeFinding({ kind, message: "The account is required" }, true)).toEqual({
      level: "error",
      message: "Empty data: The account is required",
    });
  }
});

it("warns about untested controls only on the populated pass", () => {
  const noSteps = { empty: false, stepCount: 0, hasControls: true };
  expect(missingCheckStepsFinding(noSteps)?.level).toBe("warning");
  expect(missingCheckStepsFinding({ ...noSteps, empty: true })).toBeUndefined();
  expect(missingCheckStepsFinding({ ...noSteps, stepCount: 1 })).toBeUndefined();
  expect(missingCheckStepsFinding({ ...noSteps, hasControls: false })).toBeUndefined();
});

it("identifies the first failed interaction in the report", () => {
  expect(interactionFinding(0, "fill", null)).toBeUndefined();
  expect(interactionFinding(1, "expect", "The balance did not change.")).toEqual({
    level: "error",
    message: "Step 2 (expect): The balance did not change.",
  });
});

it("allows warnings and blocks errors while preserving report evidence", () => {
  const warning = { level: "warning", message: "No interactions were supplied" } as const;
  const error = { level: "error", message: "Missing table", file: "app.json" } as const;
  const shots: AppCheckResult["shots"] = [
    { state: "empty", mimeType: "image/png", data: "empty-shot" },
    { state: "populated", mimeType: "image/png", data: "populated-shot" },
    { state: "after-steps", mimeType: "image/png", data: "after-shot" },
  ];

  expect(appCheckReport([warning], shots)).toEqual({ ok: true, findings: [warning], shots });
  expect(appCheckReport([warning, error], shots.slice(0, 2))).toEqual({
    ok: false,
    findings: [warning, error],
    shots: shots.slice(0, 2),
  });
});
