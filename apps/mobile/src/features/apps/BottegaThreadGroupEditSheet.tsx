/**
 * [INPUT]: ThreadGroup route parameter and mobile thread group actions.
 * [OUTPUT]: BottegaThreadGroupEditSheet — mobile group editor backed by the decoupled icon-editor state machine.
 * [POS]: Delegated from inherited ThreadGroupEditSheet so tab browsing never overwrites icons on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useNavigation } from "@react-navigation/native";
import { editedMobileThreadGroup } from "@t3tools/client-runtime/bottega/mobile-thread-group-editor";
import {
  changeThreadGroupEmojiInput,
  changeThreadGroupMonogramInput,
  normalizeValidMonogram,
  removeThreadGroupIcon,
  selectThreadGroupIconColor,
  selectThreadGroupLucideIcon,
  switchThreadGroupIconTab,
} from "@t3tools/client-runtime/bottega/thread-group-editor-state";
import { groupIconColorLabels, groupIconNames } from "@t3tools/client-runtime/thread-group-editor";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { ProjectIconColor, type ProjectIconOverride } from "@t3tools/contracts/project";
import { PROJECT_ICON_COLORS } from "@t3tools/shared/mobileTheme";
import { useGT, useMessages } from "gt-react-native";
import { useState, type ComponentType } from "react";
import { Pressable, View } from "react-native";

import { AppText, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { FitSheet } from "../../components/ui/FitSheet";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { editThreadGroup, threadGroupDraft } from "../threads/threadGroupActions";

export function BottegaThreadGroupEditSheet({
  group,
  Icon,
}: {
  readonly group: ThreadGroup;
  readonly Icon: ComponentType<{ readonly icon: ProjectIconOverride; readonly size: number }>;
}) {
  const navigation = useNavigation();
  const gt = useGT();
  const m = useMessages();
  const [draft, setDraft] = useState(() => threadGroupDraft(group));
  const [search, setSearch] = useState("");
  const { iconState } = draft;
  const next = editedMobileThreadGroup(draft);
  const modes = [
    { value: "lucide", label: gt`Icon` },
    { value: "emoji", label: gt`Emoji` },
    { value: "monogram", label: gt`Monogram` },
  ] as const;
  const inputLabel =
    iconState.browseTab === "lucide"
      ? gt`Search`
      : iconState.browseTab === "emoji"
        ? gt`Emoji`
        : gt`Letters`;
  const inputStyle = "min-h-12 rounded-xl bg-subtle px-4 text-base";
  const names = iconState.browseTab === "lucide" ? groupIconNames(search) : [];
  const selectedLucideName =
    iconState.selectedIcon?.kind === "lucide" ? iconState.selectedIcon.name : undefined;
  const invalidMonogram =
    iconState.browseTab === "monogram" && normalizeValidMonogram(iconState.monogramInput) === null;

  return (
    <FitSheet
      avoidsKeyboard
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      header={
        <SheetHeader
          title={gt`Edit group`}
          onCancel={() => navigation.goBack()}
          confirm={{
            label: gt`Save`,
            disabled: !next,
            onPress: () => {
              if (!next) return;
              editThreadGroup(draft, m);
              navigation.goBack();
            },
          }}
        />
      }
      footer={
        iconState.selectedIcon !== undefined ? (
          <Button
            fullWidth
            tone="text"
            label={gt`Remove icon`}
            onPress={() => setDraft({ ...draft, iconState: removeThreadGroupIcon(iconState) })}
          />
        ) : null
      }
    >
      <View className="flex-row items-center gap-3">
        {iconState.selectedIcon ? <Icon icon={iconState.selectedIcon} size={28} /> : null}
        <AppTextInput
          className={`${inputStyle} flex-1`}
          accessibilityLabel={gt`Group name`}
          placeholder={gt`Group name`}
          maxLength={80}
          value={draft.name}
          onChangeText={(name) => setDraft({ ...draft, name })}
        />
      </View>
      <SegmentedControl
        options={modes}
        selected={iconState.browseTab}
        onSelect={(mode) =>
          setDraft({ ...draft, iconState: switchThreadGroupIconTab(iconState, mode) })
        }
      />
      <AppTextInput
        key={iconState.browseTab}
        className={inputStyle}
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel={inputLabel}
        placeholder={inputLabel}
        value={
          iconState.browseTab === "lucide"
            ? search
            : iconState.browseTab === "emoji"
              ? iconState.emojiInput
              : iconState.monogramInput
        }
        onChangeText={(value) => {
          if (iconState.browseTab === "lucide") {
            setSearch(value);
            return;
          }
          setDraft({
            ...draft,
            iconState:
              iconState.browseTab === "emoji"
                ? changeThreadGroupEmojiInput(iconState, value)
                : changeThreadGroupMonogramInput(iconState, value),
          });
        }}
      />
      {invalidMonogram ? (
        <AppText className="text-xs text-destructive">{gt`One or two letters or numbers.`}</AppText>
      ) : null}
      {iconState.browseTab !== "emoji" ? (
        <View className="flex-row flex-wrap">
          {ProjectIconColor.literals.map((color) => (
            <Pressable
              key={color}
              accessibilityRole="button"
              accessibilityLabel={m(groupIconColorLabels[color])}
              accessibilityState={{ selected: iconState.browseColor === color }}
              className="size-[44px] items-center justify-center"
              onPress={() =>
                setDraft({ ...draft, iconState: selectThreadGroupIconColor(iconState, color) })
              }
            >
              <View
                className="size-8 items-center justify-center rounded-full"
                style={{
                  borderColor: PROJECT_ICON_COLORS[color],
                  borderWidth: iconState.browseColor === color ? 2 : 0,
                }}
              >
                <View
                  className="size-6 rounded-full"
                  style={{ backgroundColor: PROJECT_ICON_COLORS[color] }}
                />
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
      {iconState.browseTab === "lucide" ? (
        <View className="flex-row flex-wrap">
          {names.length === 0 ? (
            <AppText className="text-sm text-foreground-muted">{gt`No results`}</AppText>
          ) : null}
          {names.map((name) => (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={name}
              accessibilityState={{ selected: selectedLucideName === name }}
              className={
                selectedLucideName === name
                  ? "size-[44px] items-center justify-center rounded-xl bg-subtle"
                  : "size-[44px] items-center justify-center"
              }
              onPress={() =>
                setDraft({ ...draft, iconState: selectThreadGroupLucideIcon(iconState, name) })
              }
            >
              <Icon icon={{ kind: "lucide", name, color: iconState.browseColor }} size={22} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </FitSheet>
  );
}
