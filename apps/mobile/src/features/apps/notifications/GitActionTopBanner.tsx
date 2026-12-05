/**
 * [INPUT]: GitActionProgress state, dismissal callback, optional PR opener, and compact pill flag.
 * [OUTPUT]: Top push notification overlay for Git actions and keyboard-shortcut copy confirmations.
 * [POS]: Unifies thread Git progress and keyboard copy feedback under the Option D top push system.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";

import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import type { GitActionProgress } from "../../../state/use-vcs-action-state";
import { TopPushBanner, TopPushOverlayHost } from "./TopPushBanner";

export function GitActionTopBanner(props: {
  readonly progress: GitActionProgress;
  readonly onDismiss: () => void;
  readonly onOpenPullRequest?: (url: string) => Promise<boolean>;
  readonly compactSuccess?: boolean;
}) {
  const gt = useGT();
  const { progress, onDismiss, onOpenPullRequest } = props;

  if (progress.phase === "idle") return null;

  const title = progress.label ?? gt`Source control`;
  const isCompactCopy = props.compactSuccess === true && progress.phase === "success";
  const handleOpenPullRequest = () => {
    if (!progress.prUrl) return;
    void (onOpenPullRequest
      ? onOpenPullRequest(progress.prUrl)
      : tryOpenExternalUrl(progress.prUrl, "pull-request"));
  };

  const badgeKind =
    progress.phase === "error" ? "danger" : progress.phase === "success" ? "success" : "working";

  return (
    <TopPushOverlayHost>
      <TopPushBanner
        testID="git-action-top-banner"
        variant={isCompactCopy ? "compact" : "banner"}
        iconKind="git"
        badge={{ kind: badgeKind }}
        title={title}
        description={isCompactCopy ? undefined : (progress.description ?? undefined)}
        action={
          progress.prUrl
            ? {
                label: gt({ context: "verb, opens the pull request" })`View`,
                onPress: handleOpenPullRequest,
              }
            : undefined
        }
        onDismiss={progress.phase === "running" ? undefined : onDismiss}
      />
    </TopPushOverlayHost>
  );
}
