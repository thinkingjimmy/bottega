/**
 * [INPUT]: A composer trigger command item or category ID, plus icon size and tint options.
 * [OUTPUT]: Consistent leading icons across the inline popover, Quick Strip chips, and Inset Grouped sheet rows.
 * [POS]: Shared icon renderer for `@`, `/`, `#`, and `$` composer trigger surfaces on iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ComposerTriggerCategoryId } from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import {
  resolveProviderSkillSourceKind,
  type ProviderSkillSourceKind,
} from "@t3tools/client-runtime/providerSkills";
import type { BottegaComposerSkillId } from "@t3tools/contracts/composerContext";

import { ENVIRONMENT_MACHINE_SYMBOLS } from "../../../components/EnvironmentMachineSymbol";
import { PierreEntryIcon } from "../../../components/PierreEntryIcon";
import { ProviderIcon } from "../../../components/ProviderIcon";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { pullRequestStatus } from "../../pull-requests/pullRequestStatus";
import type { ComposerCommandItem } from "../../threads/composerCommandItem";

export const COMPOSER_TRIGGER_CATEGORY_SYMBOL: Record<ComposerTriggerCategoryId, AppSymbolName> = {
  files: "folder",
  threads: "text.bubble",
  skills: "cube",
  models: "brain",
  machines: "server.rack",
  create: "macwindow",
  add: "paperclip",
  conversation: "bubble.left",
  provider: "terminal",
};

const SKILL_SOURCE_SYMBOL_BY_KIND: Record<ProviderSkillSourceKind, AppSymbolName> = {
  app: "square.grid.2x2",
  repo: "folder",
  project: "folder",
  personal: "person.crop.circle",
  system: "gearshape",
  other: "cube",
};

const CREATION_SYMBOL: Record<BottegaComposerSkillId, AppSymbolName> = {
  "create-app": "macwindow",
  "design-options": "rectangle.3.group",
  "open-artifact-create-slides": "display",
  "open-artifact-create-docs": "doc.text",
  "open-artifact-create-whiteboard": "paintbrush.pointed",
  "open-artifact-create-sheets": "tablecells",
  "open-artifact-create-data": "chart.bar.xaxis",
  "open-artifact-create-design-system": "paintpalette",
  "open-artifact-create-motion": "film",
  "use-base": "internaldrive",
  "ui-review": "eye",
};

function composerTriggerItemSymbol(item: ComposerCommandItem): AppSymbolName | null {
  switch (item.type) {
    case "bottega-action":
      if (item.action.kind === "attach") return "paperclip";
      if (item.action.kind === "sketch") return "pencil";
      return CREATION_SYMBOL[item.action.skillId];
    case "pull-request":
      return pullRequestStatus(item.pullRequest).icon;
    case "slash-command":
    case "provider-slash-command":
      return "terminal";
    case "skill":
      return SKILL_SOURCE_SYMBOL_BY_KIND[resolveProviderSkillSourceKind(item.skill)];
    case "path":
    case "model":
      return null;
    case "thread":
      return "text.bubble";
    case "environment":
      return ENVIRONMENT_MACHINE_SYMBOLS[item.machine];
  }
}

export function ComposerTriggerItemIcon(props: {
  readonly item: ComposerCommandItem;
  readonly size: number;
  readonly ariaHidden?: boolean;
}) {
  if (props.item.type === "path") {
    return <PierreEntryIcon path={props.item.path} kind={props.item.kind} size={props.size} />;
  }
  if (props.item.type === "model") {
    return (
      <ProviderIcon
        iconUrl={props.item.option.providerIconUrl}
        provider={props.item.option.providerDriver}
        size={props.size}
      />
    );
  }
  const iconName = composerTriggerItemSymbol(props.item);
  if (!iconName) return null;
  return (
    <SymbolView
      aria-hidden={props.ariaHidden || undefined}
      name={iconName}
      size={props.size}
      tintColorClassName={
        props.item.type === "pull-request"
          ? pullRequestStatus(props.item.pullRequest).tint
          : "accent-icon-subtle"
      }
      type="monochrome"
    />
  );
}
