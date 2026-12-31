/**
 * [INPUT]: A proposed Git action, project and computer.
 * [OUTPUT]: Delivery limits for generated text, or cancellation before any Git changes.
 * [POS]: Shared by draft threads and saved conversations.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { aiSharing } from "./aiSharing";
import { needsGitGeneration } from "./aiSharing.logic";

export async function authorizeGit(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  input: Parameters<typeof needsGitGeneration>[0],
) {
  return needsGitGeneration(input)
    ? aiSharing.authorize({ environmentId, projectId, purpose: "git" })
    : {};
}
