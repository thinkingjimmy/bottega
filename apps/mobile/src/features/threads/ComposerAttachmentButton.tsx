/**
 * [INPUT]: Attachment permissions and the active composer draft, project, and creation skills.
 * [OUTPUT]: The plus button and its grouped Android sheet or native menu.
 * [POS]: Shares the mobile plus button between messages and attachment-only inputs.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MenuAction } from "@react-native-menu/menu";
import type { BottegaComposerSkillId, ScopedProjectRef } from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Keyboard, Platform, Pressable } from "react-native";

import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import type { ComposerMediaSource } from "../../lib/composerImages";
// bottega: Show first-party skills beside file and photo actions.
import { insertAppSkill, mobileComposerSkills } from "../apps/composerSkills";
import { AndroidComposerAddSheet } from "../apps/workspace/AndroidComposerChoices";
import { useComposerCamera } from "./ComposerCamera";

const MEDIA_MENU_ACTIONS = [
  { id: "camera", title: msg("Take Photo"), image: "camera" },
  { id: "photos", title: msg("Photo Library"), image: "photo" },
] as const satisfies readonly MenuAction[];
const FILES_MENU_ACTION = {
  id: "files",
  title: msg("Choose Files"),
  image: "folder",
} as const satisfies MenuAction;

const CREATION_ENTRIES = {
  "create-app": { title: msg("App"), icon: "macwindow" },
  "design-options": { title: msg("Design options"), icon: "square.grid.2x2" },
  "open-artifact-create-slides": { title: msg("Slides"), icon: "rectangle.on.rectangle" },
  "open-artifact-create-docs": { title: msg("Document"), icon: "doc.text" },
  "open-artifact-create-whiteboard": { title: msg("Whiteboard"), icon: "paintbrush.pointed" },
  "open-artifact-create-sheets": { title: msg("Spreadsheet"), icon: "tablecells" },
  "open-artifact-create-data": { title: msg("Data report"), icon: "chart.bar.xaxis" },
  "open-artifact-create-design-system": { title: msg("Design system"), icon: "paintbrush" },
  "open-artifact-create-motion": { title: msg("Motion"), icon: "video" },
  "use-base": { title: msg("Base record"), icon: "internaldrive" },
} satisfies Record<
  BottegaComposerSkillId,
  { readonly title: string; readonly icon: AppSymbolName }
>;

export function ComposerAttachmentButton(props: {
  readonly disabled?: boolean;
  readonly size?: "regular" | "large";
  readonly supportsFiles?: boolean;
  readonly children?: ReactNode;
  readonly skillDraft?: { readonly key: string; readonly project: ScopedProjectRef };
  readonly onSketch?: (() => void) | undefined;
  readonly onPickMedia: (source: ComposerMediaSource) => Promise<void>;
  readonly onPickFiles?: () => Promise<void>;
}) {
  const gt = useGT();
  const m = useMessages();
  const { scale } = useAndroidControlSizing();
  const { camera, takePhoto } = useComposerCamera();
  const [sheetOpen, setSheetOpen] = useState(false);
  const useAndroidAddSheet = Platform.OS === "android" && !props.children;
  if (sheetOpen && props.disabled) setSheetOpen(false);
  // bottega: Skill and attachment actions are available independently.
  const { skillDraft } = props;
  const skills = skillDraft ? mobileComposerSkills : [];
  const label = props.children
    ? gt`Add image`
    : skills.length
      ? gt`Add to message`
      : gt`Add attachment`;
  const attachments =
    props.supportsFiles && props.onPickFiles
      ? [...MEDIA_MENU_ACTIONS, FILES_MENU_ACTION]
      : MEDIA_MENU_ACTIONS;
  const actions: ReadonlyArray<MenuAction> = [
    ...attachments,
    ...(props.onSketch ? [{ id: "sketch", title: msg("Sketch"), image: "pencil" }] : []),
    ...skills,
  ];
  const selectAction = (id: string) => {
    setSheetOpen(false);
    if (id === "camera") void props.onPickMedia({ takePhoto });
    else if (id === "photos") void props.onPickMedia("library");
    else if (id === "files") void props.onPickFiles?.();
    else if (id === "sketch") props.onSketch?.();
    else if (skillDraft) {
      const skill = skills.find((action) => action.id === id);
      if (skill)
        insertAppSkill(skillDraft.key, skill.skillId, m(skill.title), {
          project: skillDraft.project,
        });
    }
  };
  const button = props.children ?? (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled }}
      className="size-[44px] shrink-0 items-center justify-center rounded-full active:opacity-70 disabled:opacity-50"
      disabled={props.disabled}
      onPress={
        useAndroidAddSheet
          ? () => {
              Keyboard.dismiss();
              setSheetOpen(true);
            }
          : undefined
      }
    >
      <SymbolView
        name="plus"
        size={Math.round((props.size === "large" ? 26 : 20) * scale)}
        weight="regular"
        tintColorClassName="accent-icon"
        type="monochrome"
      />
    </Pressable>
  );

  return (
    <>
      {camera}
      {props.disabled ? (
        button
      ) : useAndroidAddSheet ? (
        <>
          {button}
          {sheetOpen ? (
            <AndroidComposerAddSheet
              attachments={attachments.map(({ id, title, image }) => ({
                id,
                title: m(title),
                icon: image,
              }))}
              canSketch={props.onSketch !== undefined}
              creation={skills.map(({ id, skillId }, index) => {
                const entry = CREATION_ENTRIES[skillId];
                return {
                  id,
                  title: m(entry.title),
                  icon: entry.icon,
                  divider:
                    index > 0 &&
                    (skillId === "use-base" || skills[index - 1]?.skillId === "create-app"),
                };
              })}
              onSelect={selectAction}
              onClose={() => setSheetOpen(false)}
            />
          ) : null}
        </>
      ) : (
        <Menu
          accessible
          accessibilityLabel={label}
          accessibilityRole="button"
          actions={actions.map((action) => ({ ...action, title: m(action.title) }))}
          onPressAction={({ nativeEvent }) => selectAction(nativeEvent.event)}
        >
          {button}
        </Menu>
      )}
    </>
  );
}
