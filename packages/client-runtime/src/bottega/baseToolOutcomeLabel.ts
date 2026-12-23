/**
 * [INPUT]: Base attachment writeback tool call output, tool name, and an i18n message resolver.
 * [OUTPUT]: Distinct lifecycle outcome labels separating pending, settled-queue, and committed Base table writes.
 * [POS]: Bottega helper behind t3ToolSummary.ts so Base-specific label logic stays out of inherited files.
 * [PROTOCOL]: Update this header when making changes.
 */
import { BOTTEGA_BASE_TOOLS } from "@t3tools/contracts/bottega";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import { msg, mSource, type M } from "gt-i18n";

export function baseUpdateAttachmentsOutcomeLabel(
  toolName: string | null | undefined,
  output: Record<string, unknown> | undefined,
  resolve: M = mSource,
): string | undefined {
  if (resolveT3McpToolId(toolName) !== BOTTEGA_BASE_TOOLS.updateAttachments) {
    return undefined;
  }
  switch (output?.status) {
    case "armed":
      return resolve(msg("Waiting for generated image"));
    case "bound":
      return resolve(msg("Generating image for table"));
    case "executing":
      return resolve(msg("Saving generated image to table"));
    case "completed":
      return resolve(msg("Image writeback completed"));
    case "cancelled":
      return resolve(msg("Image writeback cancelled"));
    case "failed":
      return resolve(msg("Image writeback failed"));
    case "expired":
      return resolve(msg("Image writeback expired"));
    case "updated":
    case "replayed":
      return resolve(msg("Saved to table"));
    default:
      return output?.record !== undefined ? resolve(msg("Saved to table")) : undefined;
  }
}
