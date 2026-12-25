/**
 * [INPUT]: A validated artifact ID, the Markdown label, and the conversation's environment.
 * [OUTPUT]: A local link that opens the artifact on its card's surface without browsing to a port.
 * [POS]: Renders chat references before the generic website and file link handlers.
 * [PROTOCOL]: Update this header when making changes.
 */

import { artifactLinkTarget } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import { openArtifactHref, parseOpenArtifactLink } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { escapeMarkdownLinkLabel } from "@t3tools/shared/threadLinks";
import { useGT } from "gt-react";
import { BoxesIcon } from "lucide-react";
import { toastManager } from "~/components/ui/toast";
import { useTimelineVisibleTurnItems } from "~/state/entities";
import { useEnvironmentConnected } from "~/state/environments";
import { useEnvironmentScope } from "~/state/session";
import { getCachedOpenArtifactSeed } from "../space/spaceArtifactSummaryCache.logic";
import { artifactTypeIcons } from "./artifactTypeIcons";
import { useOpenArtifact } from "./openArtifactPreview";

export function MarkdownArtifactLink({
  threadRef,
  artifactId,
  label,
}: {
  threadRef: ScopedThreadRef | undefined;
  artifactId: string;
  label: string;
}) {
  const gt = useGT();
  const source = threadRef ?? null;
  const environmentId = source?.environmentId ?? null;
  const connected = useEnvironmentConnected(environmentId);
  const canOpen = useEnvironmentScope(environmentId, AuthPreviewOperateScope);
  const rows = useTimelineVisibleTurnItems(source);
  const card = artifactLinkTarget(rows, artifactId);
  const open = useOpenArtifact(source, card.threadId);
  const summary = getCachedOpenArtifactSeed(environmentId, artifactId);
  const type = card.type ?? summary?.type;
  const Icon = type ? artifactTypeIcons[type] : BoxesIcon;
  const title =
    label && !parseOpenArtifactLink(label) ? label : card.title || summary?.title || gt`Artifact`;

  if (!source) return <span>{title}</span>;
  const href = openArtifactHref(artifactId);
  return (
    <a
      href={href}
      data-markdown-copy={`[${escapeMarkdownLinkLabel(title)}](${href})`}
      onAuxClick={(event) => event.preventDefault()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!connected || !canOpen) {
          toastManager.add({
            type: "error",
            title: gt`Could not open the artifact`,
            description: connected
              ? gt`You need preview access to open this artifact.`
              : gt`The source environment is not connected.`,
          });
          return;
        }
        void open(card.itemId, { artifactId, title: card.title || summary?.title || title, type });
      }}
    >
      <Icon aria-hidden className="mr-1 inline-block size-[1em] align-[-0.12em]" />
      {title}
    </a>
  );
}
