/**
 * [INPUT]: Chat Markdown destinations and the current conversation's visible artifact cards.
 * [OUTPUT]: Native link icons, copy actions and the same editor navigation as a card tap.
 * [POS]: Handles artifact references before general website and device loopback links.
 * [PROTOCOL]: Update this header when making changes.
 */

import { artifactLinkTarget } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import {
  openArtifactHref,
  parseOpenArtifactLink,
  type OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react-native";
import { CONTEXT_CHIP_ICON_SOURCES } from "../../../lib/contextChipIcons.generated";
import { copyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { appAtomRegistry } from "../../../state/atom-registry";
import { environmentThreadDetails } from "../../../state/threads";
import { useOpenArtifactCard } from "./useOpenArtifactCard";

const icons = {
  design: "layout-template",
  slides: "presentation",
  docs: "file",
  whiteboard: "paintbrush",
  sheets: "table",
  data: "chart-bar",
  "design-system": "swatch-book",
  motion: "clapperboard",
} as const satisfies Record<OpenArtifactTypeId, keyof typeof CONTEXT_CHIP_ICON_SOURCES>;

export function useArtifactLinks(scope: ScopedThreadRef | null) {
  const gt = useGT();
  const { openSource } = useOpenArtifactCard(scope);
  const target = (id: string) =>
    artifactLinkTarget(
      scope
        ? appAtomRegistry.get(environmentThreadDetails.timelineVisibleTurnItemsAtom(scope))
        : [],
      id,
    );
  return {
    open(href: string) {
      const id = parseOpenArtifactLink(href);
      if (!id) return false;
      const card = target(id);
      void openSource(card.itemId, card.threadId);
      return true;
    },
    customization(href: string, color: string) {
      const id = parseOpenArtifactLink(href);
      if (!id) return;
      const { type } = target(id);
      return {
        color,
        iconTintColor: color,
        icon: CONTEXT_CHIP_ICON_SOURCES[type ? icons[type] : "boxes"],
      };
    },
    menu(href: string) {
      const id = parseOpenArtifactLink(href);
      if (!id) return;
      return {
        title: target(id).title || gt`Artifact`,
        actions: [
          { id: "enriched-open-link", title: gt`Open` },
          { id: "copy-artifact-link", title: gt`Copy link` },
        ],
      };
    },
    handleMenuAction(href: string, action: string, cancelPendingCopy: () => void) {
      if (action !== "copy-artifact-link") return false;
      const id = parseOpenArtifactLink(href);
      if (!id) return false;
      cancelPendingCopy();
      copyTextWithHaptic(openArtifactHref(id));
      return true;
    },
  };
}
