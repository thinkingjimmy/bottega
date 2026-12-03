/**
 * [INPUT]: Projected notification, system notice, and failure items, with localized messages.
 * [OUTPUT]: WorkLogNotice, WorkLogNoticeItem, isWorkLogNotice, and presentWorkLogNotice.
 * [POS]: Shared status, summary, and diagnostic text for web and native chat notices.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { truncate } from "@t3tools/shared/String";
import { msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

export type WorkLogNoticeItem = Extract<
  OrchestrationV2TurnItem,
  { type: "system_notice" | "notification" | "error" }
>;

export interface WorkLogNotice {
  readonly tone: "neutral" | "warning" | "error" | "success";
  readonly status: string;
  readonly summary: string;
  readonly detail: string | null;
  readonly detailLabel: string;
  readonly help?: string;
  readonly accessibleLabel?: string;
}

export function isWorkLogNotice(item: OrchestrationV2TurnItem): item is WorkLogNoticeItem {
  switch (item.type) {
    case "notification":
      return true;
    case "system_notice":
      return item.openArtifactId === undefined && item.baseTable === undefined;
    case "error":
      return item.status === "failed" || item.retry !== undefined;
    default:
      return false;
  }
}

const MCP_STARTUP_TITLE = /^MCP server (.+) failed to start$/u;
const MCP_STARTUP_TIMEOUT = /^MCP client for `([^`]+)` timed out after (\d+) seconds?\./u;

function noticeSummary(text: string): string {
  return truncate(text.trim().split(/\r?\n/u, 1)[0] ?? "", 150);
}

export function presentWorkLogNotice(
  item: WorkLogNoticeItem,
  resolve: MFunctionType,
  { signedIn = false, resetTime }: { signedIn?: boolean; resetTime?: string | null } = {},
): WorkLogNotice {
  const notice = (
    tone: WorkLogNotice["tone"],
    status: string,
    summary: string,
    raw?: string,
    detailLabel = resolve(msg("Original message")),
  ): WorkLogNotice => ({
    tone,
    status,
    summary,
    detail: raw?.trim() && raw.trim() !== summary ? raw : null,
    detailLabel,
  });

  if (item.type === "system_notice") {
    const server = item.mcpSignIn?.server;
    if (server !== undefined) {
      return {
        ...notice(
          signedIn ? "success" : "warning",
          signedIn ? resolve(msg("Signed in")) : resolve(msg("Needs sign-in")),
          server,
          item.message,
          resolve(msg("Original error")),
        ),
        accessibleLabel: signedIn
          ? resolve(msg("Signed in to {server}", { server }))
          : resolve(msg("{server} needs sign-in", { server })),
      };
    }

    // These titles are set by the server, including on existing timeline records.
    const title = item.title?.trim() ?? "";
    if (title === "Server shut down" || title === "Server restarted") {
      return notice(
        "warning",
        resolve(msg("Interrupted")),
        title === "Server shut down"
          ? resolve(msg("The server shut down before the turn finished."))
          : resolve(msg("The server restarted before the turn finished.")),
        item.message,
      );
    }
    const startupServer = MCP_STARTUP_TITLE.exec(title)?.[1];
    if (startupServer) {
      const timeout = MCP_STARTUP_TIMEOUT.exec(item.message.trim());
      const seconds = timeout?.[1] === startupServer ? timeout[2] : undefined;
      return {
        ...notice(
          "warning",
          resolve(msg("Startup failed")),
          seconds === undefined
            ? startupServer
            : resolve(
                msg("{server} timed out after {seconds} seconds", {
                  server: startupServer,
                  seconds,
                }),
              ),
          item.message,
          resolve(msg("Original error")),
        ),
        ...(seconds !== undefined &&
        item.message.includes("startup_timeout_sec") &&
        item.message.includes("config.toml")
          ? { help: resolve(msg("Adjust startup_timeout_sec in Codex’s config.toml.")) }
          : {}),
      };
    }
    const tone = item.level === "info" ? "neutral" : item.level === "error" ? "error" : "warning";
    const status =
      tone === "neutral"
        ? resolve(msg("Notice"))
        : tone === "error"
          ? resolve(msg("Error"))
          : resolve(msg("Warning"));
    return notice(tone, status, noticeSummary(title || item.message) || status, item.message);
  }

  if (item.type === "notification") {
    if (
      item.source.kind === "system" &&
      item.summary === "Bottega restarted and resumed this turn"
    ) {
      return notice(
        "neutral",
        resolve(msg("Resumed")),
        resolve(msg("Bottega restarted and continued this turn.")),
        item.detail,
        resolve(msg("Continuation instructions sent to the agent")),
      );
    }
    const summary = noticeSummary(item.summary);
    const detail = item.detail ?? item.summary;
    switch (item.outcome) {
      case "completed":
        return notice("success", resolve(msg("Completed")), summary, detail);
      case "failed":
        return notice("error", resolve(msg("Failed")), summary, detail);
      case "cancelled":
        return notice("warning", resolve(msg("Cancelled")), summary, detail);
      case "updated":
        return notice("neutral", resolve(msg("Updated")), summary, detail);
      case "unknown":
        return notice("neutral", resolve(msg("Notice")), summary, detail);
    }
  }

  if (item.status === "failed") {
    if (item.failure.class === "usage_limit") {
      const summary = resetTime
        ? resolve(msg("Usage limit reached. Retry after {resetTime}.", { resetTime }))
        : resolve(msg("Usage limit reached."));
      return notice("warning", resolve(msg("Turn stopped")), summary);
    }
    return notice(
      "error",
      resolve(msg("Turn failed")),
      noticeSummary(item.title ?? "") || resolve(msg("Provider error")),
      item.failure.message,
      resolve(msg("Original error")),
    );
  }

  const retry = item.retry;
  const progress = retry
    ? retry.maxAttempts === null
      ? String(retry.attempt)
      : `${retry.attempt}/${retry.maxAttempts}`
    : null;
  const status =
    item.status === "completed"
      ? resolve(msg("Recovered"))
      : item.status === "running"
        ? resolve(msg("Retrying"))
        : resolve(msg("Stopped"));
  const delay = retry?.retryDelayMs;
  const nextAttempt =
    item.status === "running" && delay != null && delay > 0
      ? delay < 1_000
        ? resolve(msg("Retrying in {delay}ms.", { delay }))
        : resolve(
            msg("Retrying in {delay}s.", {
              delay: (delay / 1_000).toFixed(1).replace(/\.0$/u, ""),
            }),
          )
      : null;
  return notice(
    item.status === "completed" ? "success" : "neutral",
    status,
    [progress ? resolve(msg("Attempt {progress}", { progress })) : item.title, nextAttempt]
      .filter(Boolean)
      .join(" · ") || resolve(msg("Provider error")),
    item.failure.message,
    resolve(msg("Original error")),
  );
}
