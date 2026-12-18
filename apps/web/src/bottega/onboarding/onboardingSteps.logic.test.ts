/**
 * [INPUT]: onboardingSteps.logic.
 * [OUTPUT]: Failure cases for the step list, the shown step, the projects header checkbox, and first-run CLI discovery gating.
 * [POS]: Unit tests beside the logic they guard; WelcomePage's browser tests cover the page.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import {
  resolveOnboardingStep,
  resolveOnboardingSteps,
  shouldDiscoverInstalledProviders,
  toggleAllOnboardingProjects,
} from "./onboardingSteps.logic";

const settled = {
  importHidden: false,
  importSourceCount: 0,
  scanPending: false,
  scanFailed: false,
  candidateCount: 0,
};

describe("resolveOnboardingSteps", () => {
  it.each([
    ["history import is hidden", { ...settled, importHidden: true, candidateCount: 3 }, ["agents"]],
    ["no agent has history to scan", settled, ["agents"]],
    [
      "an agent has history to scan before any scan runs",
      { ...settled, importSourceCount: 1 },
      ["agents", "projects"],
    ],
    ["the scan found projects", { ...settled, candidateCount: 2 }, ["agents", "projects"]],
    ["the scan is still running", { ...settled, scanPending: true }, ["agents", "projects"]],
    [
      "the scan failed and can be retried",
      { ...settled, scanFailed: true },
      ["agents", "projects"],
    ],
  ] as const)("when %s", (_, input, steps) => {
    expect(resolveOnboardingSteps(input)).toEqual(steps);
  });
});

describe("resolveOnboardingStep", () => {
  it("falls back to the first step when the chosen one no longer exists", () => {
    expect(resolveOnboardingStep(["agents"], "projects")).toBe("agents");
  });

  it("keeps the chosen step while it exists", () => {
    expect(resolveOnboardingStep(["agents", "projects"], "projects")).toBe("projects");
  });
});

describe("toggleAllOnboardingProjects", () => {
  const keys = ["a", "b", "c"];

  it("clears a partial selection and remembers the opt-out, so a later scan adds nothing", () => {
    expect(toggleAllOnboardingProjects(1, keys)).toEqual({ keys: [], optedOut: true });
  });

  it("clears a full selection", () => {
    expect(toggleAllOnboardingProjects(3, keys)).toEqual({ keys: [], optedOut: true });
  });

  it("selects every project from an empty selection", () => {
    expect(toggleAllOnboardingProjects(0, keys)).toEqual({ keys, optedOut: false });
  });
});

describe("shouldDiscoverInstalledProviders", () => {
  it("enables discovery only during hydrated first-run onboarding when provider management is allowed", () => {
    expect(
      shouldDiscoverInstalledProviders({
        hydrated: true,
        onboardingCompletedAt: null,
        canManageProviders: true,
      }),
    ).toBe(true);
    expect(
      shouldDiscoverInstalledProviders({
        hydrated: false,
        onboardingCompletedAt: null,
        canManageProviders: true,
      }),
    ).toBe(false);
    expect(
      shouldDiscoverInstalledProviders({
        hydrated: true,
        onboardingCompletedAt: "2026-09-01T00:00:00.000Z",
        canManageProviders: true,
      }),
    ).toBe(false);
    expect(
      shouldDiscoverInstalledProviders({
        hydrated: true,
        onboardingCompletedAt: null,
        canManageProviders: false,
      }),
    ).toBe(false);
  });
});
