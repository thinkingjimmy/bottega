/**
 * [INPUT]: Attachment permissions and the active composer draft, project, and creation skills.
 * [OUTPUT]: The plus button and its grouped Android sheet or native menu.
 * [POS]: Shares the mobile plus button between messages and attachment-only inputs.
 * [PROTOCOL]: Update this header when making changes.
 */

// bottega: Table references use the message composer on both mobile platforms.
import { NativeSpacePicker, type BaseDraft } from "../apps/baseAccess/NativeSpacePicker";
import type { MenuAction } from "@react-native-menu/menu";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { msg, useGT, useMessages } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Keyboard, Platform, Pressable } from "react-native";

import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import type { ComposerMediaSource } from "../../lib/composerImages";
// bottega: Show first-party skills beside file and photo actions.
import {
  insertAppSkill,
  mobileComposerCreationItems,
  mobileComposerSkills,
} from "../apps/composerSkills";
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
const SECRET_MENU_ACTION = {
  id: "secret",
  title: msg("Add Secret"),
  image: "lock",
} as const satisfies MenuAction;

export function ComposerAttachmentButton(props: {
  readonly disabled?: boolean;
  readonly size?: "regular" | "large";
  readonly supportsFiles?: boolean;
  readonly children?: ReactNode;
  // bottega: Hide Base on question and image-only inputs.
  readonly baseDraft?: BaseDraft;
  readonly skillDraft?: { readonly key: string; readonly project: ScopedProjectRef };
  readonly onSketch?: (() => void) | undefined;
  readonly onPickMedia: (source: ComposerMediaSource) => Promise<void>;
  readonly onPickFiles?: () => Promise<void>;
  /** Present when the environment can keep a key out of chat. */
  readonly onAddSecret?: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { scale } = useAndroidControlSizing();
  const { camera, captureMedia } = useComposerCamera();
  // bottega: Present after the platform menu finishes dismissing.
  const [spaceOpen, showSpace] = useState(false);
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
  const attachments = [
    ...MEDIA_MENU_ACTIONS,
    // bottega: This action only attaches a reference.
    ...(props.baseDraft
      ? [{ id: "space", title: msg("Add from Space"), image: "tablecells" } as const]
      : []),
    ...(props.supportsFiles && props.onPickFiles ? [FILES_MENU_ACTION] : []),
    ...(props.onAddSecret ? [SECRET_MENU_ACTION] : []),
  ];
  const actions: ReadonlyArray<MenuAction> = [
    ...attachments,
    ...(props.onSketch ? [{ id: "sketch", title: msg("Sketch"), image: "pencil" }] : []),
    ...skills,
  ];
  const selectAction = (id: string) => {
    setSheetOpen(false);
    if (id === "camera") void props.onPickMedia({ captureMedia });
    // bottega: Mount the source catalog only while choosing a table.
    else if (id === "space") showSpace(true);
    else if (id === "photos") void props.onPickMedia("library");
    else if (id === "files") void props.onPickFiles?.();
    else if (id === "secret") props.onAddSecret?.();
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
      {/* bottega: The sheet owns its search and dismissal. */}
      {spaceOpen && props.baseDraft ? (
        <NativeSpacePicker draft={props.baseDraft} close={() => showSpace(false)} />
      ) : null}
      {props.disabled ? (
        button
      ) : useAndroidAddSheet ? (
        <>
          {button}
          {sheetOpen ? (
            <AndroidComposerAddSheet
              attachments={attachments.map(({ id, title, image }) => ({
                id,
                title: m(
                  id === "camera" && props.supportsFiles ? msg("Take Photo or Video") : title,
                ),
                icon: image,
              }))}
              canSketch={props.onSketch !== undefined}
              // bottega: Build creation sheet items and dividers in the mobile Apps composer module.
              creation={mobileComposerCreationItems(skills, m)}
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
          actions={actions.map((action) => ({
            ...action,
            title: m(
              action.id === "camera" && props.supportsFiles
                ? msg("Take Photo or Video")
                : action.title,
            ),
          }))}
          onPressAction={({ nativeEvent }) => selectAction(nativeEvent.event)}
        >
          {button}
        </Menu>
      )}
    </>
  );
}
