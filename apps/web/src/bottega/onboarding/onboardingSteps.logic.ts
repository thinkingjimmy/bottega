/**
 * [INPUT]: The project scan's state, onboarding hydration/permission state, and the history-import feature policy, read by WelcomePage.
 * [OUTPUT]: resolveOnboardingSteps, resolveOnboardingStep, toggleAllOnboardingProjects, shouldDiscoverInstalledProviders.
 * [POS]: apps/web/src/bottega/onboarding's pure rules; WelcomePage calls them, the scene renders the result.
 * [PROTOCOL]: Update this header when making changes.
 */

export type OnboardingStep = "agents" | "projects";

/**
 * Projects is its own step while there are agents whose history can be scanned, a scan still
 * looking, or a failed scan to retry. The scan starts only when the person asks for it there,
 * so the step cannot wait for results to exist. Otherwise the agents step finishes setup.
 */
export function resolveOnboardingSteps(input: {
  readonly importHidden: boolean;
  readonly importSourceCount: number;
  readonly scanPending: boolean;
  readonly scanFailed: boolean;
  readonly candidateCount: number;
}): ReadonlyArray<OnboardingStep> {
  if (input.importHidden) return ["agents"];
  return input.importSourceCount > 0 ||
    input.candidateCount > 0 ||
    input.scanPending ||
    input.scanFailed
    ? ["agents", "projects"]
    : ["agents"];
}

/** A later scan can remove the projects step, so the chosen step is shown only while it exists. */
export function resolveOnboardingStep(
  steps: ReadonlyArray<OnboardingStep>,
  chosen: OnboardingStep,
): OnboardingStep {
  return steps.includes(chosen) ? chosen : "agents";
}

/**
 * The projects header checkbox: any selection clears to none and records the opt-out, so a later
 * scan does not pick projects again; an empty selection picks every project.
 */
export function toggleAllOnboardingProjects(
  selectedCount: number,
  allKeys: ReadonlyArray<string>,
): { readonly keys: ReadonlyArray<string>; readonly optedOut: boolean } {
  return selectedCount > 0 ? { keys: [], optedOut: true } : { keys: allKeys, optedOut: false };
}

/**
 * Installed CLI auto-discovery runs only during genuine first-run onboarding once client settings
 * are hydrated and the session can manage providers, never when Welcome is reopened from Settings.
 */
export function shouldDiscoverInstalledProviders(input: {
  readonly hydrated: boolean;
  readonly onboardingCompletedAt: string | null;
  readonly canManageProviders: boolean;
}): boolean {
  return input.hydrated && input.onboardingCompletedAt === null && input.canManageProviders;
}
