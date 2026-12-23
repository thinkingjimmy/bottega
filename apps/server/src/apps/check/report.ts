/**
 * [INPUT]: App runtime reports, interaction outcomes, and captured screenshots.
 * [OUTPUT]: Findings and the result used to decide whether an App can publish.
 * [POS]: Pure report rules shared by the check fixture and service.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppCheckResult, AppCheckStep, AppErrorReport } from "@t3tools/contracts/bottega";

export type CheckFinding = AppCheckResult["findings"][number];

export function runtimeFinding(
  { kind, message }: Pick<AppErrorReport, "kind" | "message">,
  empty: boolean,
): CheckFinding {
  return {
    level: kind === "console" ? "warning" : "error",
    message: (empty ? "Empty data: " : "") + message,
  };
}

export function missingCheckStepsFinding(input: {
  readonly empty: boolean;
  readonly stepCount: number;
  readonly hasControls: boolean;
}): CheckFinding | undefined {
  if (input.empty || input.stepCount !== 0 || !input.hasControls) return;
  return {
    level: "warning",
    message: "The App has buttons or forms. Include steps to check its main actions.",
  };
}

export function interactionFinding(
  index: number,
  action: AppCheckStep["do"],
  failure: unknown,
): CheckFinding | undefined {
  if (typeof failure !== "string") return;
  return { level: "error", message: "Step " + (index + 1) + " (" + action + "): " + failure };
}

export function appCheckReport(
  findings: AppCheckResult["findings"],
  shots: AppCheckResult["shots"],
): AppCheckResult {
  return { ok: !findings.some(({ level }) => level === "error"), findings, shots };
}
