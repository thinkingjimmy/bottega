/**
 * [INPUT]: Visible composer skills, shared creation labels, and file and sketch actions.
 * [OUTPUT]: The composer plus menu, removable skill chips, and their creation icons.
 * [POS]: Supplies Bottega actions to the Web and Electron chat composer.
 * [PROTOCOL]: Update this header when making changes.
 */

import { composerCreationCommands } from "@t3tools/client-runtime/bottega/composer-slash-menu";
import type { BottegaDesignOptions } from "@t3tools/contracts/bottega";
import {
  openArtifactTypeForComposerSkill,
  type BottegaComposerSkillId,
} from "@t3tools/contracts/composerContext";
import { formatBottegaDesignChipLabel } from "@t3tools/shared/bottega/designOptionsCopy";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { T, useGT, useMessages } from "gt-react";
import { createElement, use } from "react";
import {
  AppWindowIcon,
  AtSignIcon,
  DatabaseIcon,
  FileIcon,
  FolderIcon,
  KeyRoundIcon,
  PaperclipIcon,
  WhiteboardIcon,
  PlusIcon,
  ScanEyeIcon,
  XIcon,
  CreateIcon,
} from "~/bottega/icons";
import { ContextChip, ContextChipAction, ContextChipLabel } from "~/components/ContextChip";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { type ComposerContextReference } from "@t3tools/client-runtime/composer-editor/inline-context-references";
import { artifactTypeIcons } from "../artifacts/artifactTypeIcons";
import { BottegaDesignChipContext, DesignOptionsChipMenu } from "./DesignOptionsMenu";
import { composerSkillByReference, visibleComposerSkills } from "./composerSkills";

export function ComposerSkillIcon({
  skillId,
  className,
}: {
  skillId: BottegaComposerSkillId;
  className?: string;
}) {
  const type = openArtifactTypeForComposerSkill(skillId);
  const Icon = type
    ? artifactTypeIcons[type]
    : skillId === "create-app"
      ? AppWindowIcon
      : skillId === "ui-review"
        ? ScanEyeIcon
        : DatabaseIcon;
  return createElement(Icon, { "aria-hidden": true, className });
}

const appSkill = visibleComposerSkills.find(({ skillId }) => skillId === "create-app");
const artifactSkills = visibleComposerSkills.filter(
  ({ artifactType }) => artifactType !== undefined,
);
const baseSkill = visibleComposerSkills.find(({ skillId }) => skillId === "use-base");
const uiReviewSkill = visibleComposerSkills.find(({ skillId }) => skillId === "ui-review");
// Leave room for the composer inset and viewport gutter when both menus are open.
const menuWidth = "w-[min(12rem,calc(50dvw-1.5rem))] min-w-0";
const createSubMenuWidth = "w-[min(16rem,calc(50dvw-1.5rem))] min-w-0";

export function ComposerSkillMenu({
  prompt,
  onAttach,
  onSpace,
  onPickFolder,
  onAddSecret,
  onSketch,
  onMention,
  onSelect,
}: {
  prompt: string;
  onSketch?: (() => void) | undefined;
  onSpace?: (() => void) | undefined;
  onAttach?: (() => void) | undefined;
  onPickFolder?: (() => void) | undefined;
  onAddSecret?: (() => void) | undefined;
  onMention?: (() => void) | undefined;
  onSelect: (skill: ComposerContextReference) => void;
}) {
  const gt = useGT();
  const translate = useMessages();
  const selected = new Set(
    collectComposerContextReferences(prompt).map(
      ({ kind, contextId }) => composerSkillByReference(kind, contextId)?.skillId,
    ),
  );

  function renderSkill({
    skillId,
    contextId,
    label,
    actionId,
  }: (typeof visibleComposerSkills)[number]) {
    const command = composerCreationCommands[skillId];
    return (
      <MenuItem
        key={skillId}
        data-bottega-action={actionId}
        disabled={selected.has(skillId)}
        onClick={() => onSelect({ kind: "bottega-skill", contextId, label: translate(label) })}
      >
        <ComposerSkillIcon skillId={skillId} />
        <MenuItemLabel>{translate(command.label)}</MenuItemLabel>
        <span className="ms-auto shrink-0 font-mono text-muted-foreground text-xs">
          /{command.command}
        </span>
      </MenuItem>
    );
  }

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button type="button" variant="ghost" size="icon-sm" aria-label={gt`Add to message`} />
        }
      >
        <PlusIcon aria-hidden className="text-foreground/80" />
      </MenuTrigger>
      <MenuPopup side="top" align="start" className={menuWidth}>
        {onAttach && onPickFolder ? (
          <>
            <MenuItem onClick={onAttach}>
              <FileIcon aria-hidden />
              <MenuItemLabel>
                <T context="attach menu item, opens a file picker">Files…</T>
              </MenuItemLabel>
            </MenuItem>
            <MenuItem onClick={onPickFolder}>
              <FolderIcon aria-hidden />
              <MenuItemLabel>
                <T context="attach menu item, opens a folder picker">Folder…</T>
              </MenuItemLabel>
            </MenuItem>
          </>
        ) : onAttach ? (
          <MenuItem onClick={onAttach}>
            <PaperclipIcon aria-hidden />
            <MenuItemLabel>{gt`Attach files`}</MenuItemLabel>
          </MenuItem>
        ) : null}
        {onSpace ? (
          <MenuItem onClick={onSpace}>
            <DatabaseIcon aria-hidden />
            <MenuItemLabel>
              <T>Add from Space</T>
            </MenuItemLabel>
          </MenuItem>
        ) : null}
        {onAddSecret && (
          <MenuItem onClick={onAddSecret}>
            <KeyRoundIcon aria-hidden />
            <MenuItemLabel>
              <T context="attach menu item, opens a dialog to add an API key or password to the message">
                Secret…
              </T>
            </MenuItemLabel>
          </MenuItem>
        )}
        {onSketch && (
          <MenuItem onClick={onSketch}>
            <WhiteboardIcon aria-hidden />
            <MenuItemLabel>{gt`Sketch`}</MenuItemLabel>
          </MenuItem>
        )}
        {onMention && (
          <MenuItem onClick={onMention}>
            <AtSignIcon aria-hidden />
            <MenuItemLabel>{gt`Reference…`}</MenuItemLabel>
            <span className="ms-auto shrink-0 font-mono text-muted-foreground text-xs">@</span>
          </MenuItem>
        )}
        {visibleComposerSkills.length > 0 && (
          <>
            {(onAttach || onAddSecret || onSketch || onMention) && <MenuSeparator />}
            <MenuSub>
              <MenuSubTrigger>
                <CreateIcon aria-hidden />
                <MenuItemLabel>{gt`Create`}</MenuItemLabel>
              </MenuSubTrigger>
              <MenuSubPopup align="end" sideOffset={5} className={createSubMenuWidth}>
                {appSkill && renderSkill(appSkill)}
                {artifactSkills.length > 0 && (
                  <>
                    {appSkill && <MenuSeparator />}
                    <MenuGroup>
                      <MenuGroupLabel>{gt`Artifact`}</MenuGroupLabel>
                      {artifactSkills.map(renderSkill)}
                    </MenuGroup>
                  </>
                )}
                {baseSkill && (
                  <>
                    {(appSkill || artifactSkills.length > 0) && <MenuSeparator />}
                    {renderSkill(baseSkill)}
                  </>
                )}
                {uiReviewSkill && (
                  <>
                    {(appSkill || artifactSkills.length > 0 || baseSkill) && <MenuSeparator />}
                    {renderSkill(uiReviewSkill)}
                  </>
                )}
              </MenuSubPopup>
            </MenuSub>
          </>
        )}
      </MenuPopup>
    </Menu>
  );
}

export function BottegaSkillChip({
  kind,
  contextId,
  referenceLabel,
  designOptions,
  remove,
}: {
  kind: string;
  contextId: string;
  referenceLabel: string;
  designOptions?: BottegaDesignOptions | undefined;
  remove?: (() => void) | undefined;
}) {
  const gt = useGT();
  const translate = useMessages();
  const designContext = use(BottegaDesignChipContext);
  const skill = composerSkillByReference(kind, contextId);
  if (skill?.skillId === "design-options") {
    if (designContext?.editable) {
      return (
        <DesignOptionsChipMenu
          icon={<ComposerSkillIcon skillId="design-options" />}
          designOptions={designContext.designOptions}
          hasProjectDesignFile={designContext.hasProjectDesignFile}
          onChangeDesignOptions={designContext.onChangeDesignOptions}
          remove={remove}
        />
      );
    }
    const label = formatBottegaDesignChipLabel(designOptions, undefined, translate);
    return (
      <ContextChip kind="skill">
        <ComposerSkillIcon skillId="design-options" />
        <ContextChipLabel>{label}</ContextChipLabel>
      </ContextChip>
    );
  }
  const label = skill ? translate(skill.label) : referenceLabel;
  return (
    <ContextChip kind="skill">
      {skill ? <ComposerSkillIcon skillId={skill.skillId} /> : null}
      <ContextChipLabel>{label}</ContextChipLabel>
      {remove && (
        <ContextChipAction aria-label={gt`Remove ${{ label }}`} onClick={remove}>
          <XIcon aria-hidden />
        </ContextChipAction>
      )}
    </ContextChip>
  );
}
