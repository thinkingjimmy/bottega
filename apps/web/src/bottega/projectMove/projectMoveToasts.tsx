/**
 * [INPUT]: ProjectMoveStatus recovery/completion/failure records, message resolver, and action callbacks.
 * [OUTPUT]: Non-blocking Bottega dark solid toast payloads (completion, locked recovery with collapsible export fallback, and unlocked terminal failure/cancel notices).
 * [POS]: Shared toast option builders used by ProjectMoveHost.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectMoveStatus } from "@t3tools/contracts/bottega";
import { msg, type M } from "gt-react";

import { Button } from "~/components/ui/button";
import { stackedThreadToast } from "~/components/ui/toastHelpers";

import {
  formatProjectMoveErrorCode,
  isPermissionErrorCode,
  type ProjectMoveRecoveryKind,
} from "./projectMove.logic";

function RecoveryExportFallback({
  sourceLabel,
  targetLabel,
  onExport,
  m,
}: {
  readonly sourceLabel: string;
  readonly targetLabel: string;
  readonly onExport: () => void;
  readonly m: M;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/30 bg-foreground/8 px-2.5 py-2">
      <p className="text-xs leading-relaxed text-muted-foreground">
        {m(
          msg`If ${{ target: targetLabel }} is permanently lost, view or export original files on ${{ source: sourceLabel }} (stays read-only and never starts a new transfer).`,
        )}
      </p>
      <div>
        <Button type="button" size="xs" variant="outline" onClick={onExport}>
          {m(msg("View / export files"))}
        </Button>
      </div>
    </div>
  );
}

export function buildCompletionToastOptions(input: {
  readonly move: ProjectMoveStatus;
  readonly landedTitle?: string | null | undefined;
  readonly includeOpenAction: boolean;
  readonly onOpenTarget?: (() => void) | undefined;
  readonly onOpenHistory?: (() => void) | undefined;
  readonly m: M;
}) {
  const { move, landedTitle, includeOpenAction, onOpenTarget, onOpenHistory, m } = input;
  const description =
    landedTitle && landedTitle !== move.projectTitle
      ? m(
          msg`Saved as "${{ renamed: landedTitle }}" · ${{ source: move.sourceLabel }} is now read-only. To use on your phone, confirm it is connected to ${{ target: move.targetLabel }}.`,
        )
      : m(
          msg`${{ source: move.sourceLabel }} is now read-only. To use on your phone, confirm it is connected to ${{ target: move.targetLabel }}.`,
        );

  return stackedThreadToast({
    type: "success",
    title: m(msg`"${{ project: move.projectTitle }}" moved to ${{ target: move.targetLabel }}`),
    description,
    timeout: includeOpenAction ? 14_000 : 10_000,
    ...(includeOpenAction && onOpenTarget
      ? {
          actionProps: {
            children: m(msg("Open")),
            onClick: onOpenTarget,
          },
        }
      : {}),
    data: {
      hideCopyButton: true,
      fullDescription: true,
      ...(includeOpenAction && onOpenHistory
        ? {
            secondaryActionVariant: "ghost" as const,
            secondaryActionProps: {
              children: m(msg`${{ source: move.sourceLabel }} history`),
              onClick: onOpenHistory,
            },
          }
        : {}),
    },
  });
}

export function buildRecoveryToastOptions(input: {
  readonly kind: ProjectMoveRecoveryKind;
  readonly move: ProjectMoveStatus;
  readonly onRecheck: () => void;
  readonly onExport: () => void;
  readonly onOpenConnect: () => void;
  readonly onOpenTarget: () => void;
  readonly onOpenHistory: () => void;
  readonly onMoveAgain: () => void;
  readonly m: M;
}) {
  const {
    kind,
    move,
    onRecheck,
    onExport,
    onOpenConnect,
    onOpenTarget,
    onOpenHistory,
    onMoveAgain,
    m,
  } = input;

  const fallbackExpandable = {
    expandableLabels: {
      expand: m(msg`Can't reach ${{ target: move.targetLabel }} anymore?`),
      collapse: m(msg("Hide export fallback")),
    },
    expandableContent: (
      <RecoveryExportFallback
        sourceLabel={move.sourceLabel}
        targetLabel={move.targetLabel}
        onExport={onExport}
        m={m}
      />
    ),
  };

  switch (kind) {
    case "unknown":
      return stackedThreadToast({
        type: "warning",
        title: m(
          msg`Checking if ${{ target: move.targetLabel }} received "${{ project: move.projectTitle }}"`,
        ),
        description: m(
          msg`Connection dropped before confirmation. ${{ source: move.sourceLabel }} stays read-only while you can still browse your tables.`,
        ),
        timeout: 0,
        actionProps: {
          children: m(msg("Check again")),
          onClick: onRecheck,
        },
        data: {
          hideCopyButton: true,
          fullDescription: true,
          ...fallbackExpandable,
        },
      });
    case "cancelling":
      return stackedThreadToast({
        type: "warning",
        title: m(msg`Cancelling move to ${{ target: move.targetLabel }}`),
        description: m(
          msg`Waiting for ${{ target: move.targetLabel }} to confirm cancellation. ${{ source: move.sourceLabel }} unlocks automatically once verified.`,
        ),
        timeout: 0,
        actionProps: {
          children: m(msg("Check again")),
          onClick: onRecheck,
        },
        data: {
          hideCopyButton: true,
          fullDescription: true,
          ...fallbackExpandable,
        },
      });
    case "revoked":
      return stackedThreadToast({
        type: "error",
        title: m(msg`Reconnect ${{ target: move.targetLabel }} to verify move`),
        description: m(
          msg`You turned off the connection to ${{ target: move.targetLabel }}. Restore it manually in Connect settings, then check again.`,
        ),
        timeout: 0,
        actionProps: {
          children: m(msg("Open Connect settings")),
          onClick: onOpenConnect,
        },
        data: {
          hideCopyButton: true,
          fullDescription: true,
          secondaryActionVariant: "outline",
          secondaryActionProps: {
            children: m(msg("Check again")),
            onClick: onRecheck,
          },
          ...fallbackExpandable,
        },
      });
    case "aborted":
      return stackedThreadToast({
        type: "success",
        title: m(msg`Move cancelled. ${{ source: move.sourceLabel }} is editable again`),
        description: m(
          msg`Confirmed ${{ target: move.targetLabel }} did not receive this project. Previously enabled tasks and auto-pull were restored.`,
        ),
        timeout: 12_000,
        actionProps: {
          children: m(msg("Move again")),
          onClick: onMoveAgain,
        },
        data: {
          hideCopyButton: true,
          fullDescription: true,
        },
      });
    case "failed": {
      const permissionFailure = isPermissionErrorCode(move.lastErrorCode);
      const reason = move.lastErrorCode
        ? formatProjectMoveErrorCode(move.lastErrorCode, m)
        : m(
            msg`No changes were applied on ${{ target: move.targetLabel }}. Previously enabled tasks and auto-pull were restored.`,
          );
      return stackedThreadToast({
        type: "error",
        title: m(msg`Move did not finish. ${{ source: move.sourceLabel }} is editable again`),
        description: reason,
        timeout: 14_000,
        actionProps: permissionFailure
          ? {
              children: m(msg("Open Connect settings")),
              onClick: onOpenConnect,
            }
          : {
              children: m(msg("Move again")),
              onClick: onMoveAgain,
            },
        data: {
          hideCopyButton: true,
          fullDescription: true,
          ...(permissionFailure
            ? {
                secondaryActionVariant: "outline" as const,
                secondaryActionProps: {
                  children: m(msg("Move again")),
                  onClick: onMoveAgain,
                },
              }
            : {}),
        },
      });
    }
    case "committed":
      return stackedThreadToast({
        type: "success",
        title: m(
          msg`${{ target: move.targetLabel }} already received "${{ project: move.projectTitle }}"`,
        ),
        description: m(
          msg`${{ target: move.targetLabel }} completed verification first. ${{ source: move.sourceLabel }} now stays read-only; past chats remain readable here.`,
        ),
        timeout: 0,
        actionProps: {
          children: m(msg`Open on ${{ target: move.targetLabel }}`),
          onClick: onOpenTarget,
        },
        data: {
          hideCopyButton: true,
          fullDescription: true,
          secondaryActionVariant: "outline",
          secondaryActionProps: {
            children: m(msg`${{ source: move.sourceLabel }} history`),
            onClick: onOpenHistory,
          },
        },
      });
  }
}
