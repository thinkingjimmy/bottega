/**
 * [INPUT]: Group name, fallback name, initial icon override, and change callbacks from ThreadGroupDialog.
 * [OUTPUT]: BottegaThreadGroupEditor — unified [Icon trigger + Name input] row with Style 2 Popover (Icons, Emoji, and M-B Monogram).
 * [POS]: Bottega's compact Edit group editor loaded lazily by ThreadGroupDialog.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Tabs } from "@base-ui/react/tabs";
import {
  applyThreadGroupMonogramIcon,
  changeThreadGroupMonogramInput,
  createThreadGroupIconEditorState,
  extractFirstEmoji,
  normalizeValidMonogram,
  removeThreadGroupIcon,
  selectThreadGroupEmojiIcon,
  selectThreadGroupIconColor,
  selectThreadGroupLucideIcon,
  switchThreadGroupIconTab,
  type ThreadGroupIconEditorState,
  type ThreadGroupIconTab,
} from "@t3tools/client-runtime/bottega/thread-group-editor-state";
import type { ProjectIconColor, ProjectIconOverride } from "@t3tools/contracts/project";
import { mSource, T, useGT, useMessages } from "gt-react";
import { createElement, useState, type KeyboardEvent, type ReactNode } from "react";

import { ChevronDownIcon, PencilIcon, SearchIcon, TrashIcon, XIcon } from "~/bottega/icons";
import { ThreadGroupIcon } from "~/components/ProjectFavicon";
import { ProjectMonogram } from "~/components/ProjectMonogram";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { ScrollArea } from "~/components/ui/scroll-area";
import { lucideIconByName } from "~/lib/lucideIconByName";
import { cn } from "~/lib/utils";
import { deriveProjectIdentity } from "~/projectIdentity";
import {
  filterProjectIconNames,
  PROJECT_EMOJI_CATEGORIES,
  PROJECT_ICON_CATEGORIES,
  PROJECT_ICON_COLORS,
  projectIconColorClassName,
} from "~/projectIconOptions";

const OPTION_CELL_CLASS_NAME =
  "flex h-8.5 w-full cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none transition-[background-color,color,transform] duration-100 hover:bg-foreground/6 hover:text-foreground active:scale-95 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring forced-colors:aria-pressed:outline-2 forced-colors:aria-pressed:outline-solid forced-colors:aria-pressed:-outline-offset-2 forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-dashed forced-colors:focus-visible:-outline-offset-2";

const SOFT_FIELD_CLASS_NAME =
  "h-8 w-full min-w-0 rounded-lg border border-transparent bg-foreground/5 text-xs text-foreground outline-none transition-[background-color,border-color,box-shadow] placeholder:text-muted-foreground hover:bg-foreground/8 focus:border-ring/50 focus:bg-popover focus:ring-2 focus:ring-inset focus:ring-ring/20";

function iconLabel(name: string): string {
  return name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function PickerIcon({ name }: { readonly name: string }) {
  const icon = lucideIconByName(name);
  return icon ? createElement(icon, { className: "size-4.5" }) : null;
}

function SectionHeading({
  children,
  error = false,
}: {
  readonly children: ReactNode;
  readonly error?: boolean;
}) {
  return (
    <div
      className={cn(
        "mb-1 pl-0.5 text-2xs font-medium",
        error ? "text-destructive-foreground" : "text-muted-foreground",
      )}
    >
      {children}
    </div>
  );
}

function ColorSwatchGrid({
  selectedColor,
  ariaLabel,
  className,
  onSelect,
}: {
  readonly selectedColor: ProjectIconColor;
  readonly ariaLabel: string;
  readonly className?: string | undefined;
  readonly onSelect: (color: ProjectIconColor) => void;
}) {
  const m = useMessages();
  return (
    <div className={cn("grid grid-cols-9", className)} role="group" aria-label={ariaLabel}>
      {PROJECT_ICON_COLORS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-label={m(option.label)}
          aria-pressed={selectedColor === option.value}
          className="group/swatch flex h-6 w-full cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => onSelect(option.value)}
        >
          <span
            className={cn(
              "flex size-5.5 items-center justify-center rounded-full",
              selectedColor === option.value && "ring-2 ring-inset ring-foreground/80",
            )}
          >
            <span
              className={cn(
                "size-3.5 rounded-full ring-1 ring-inset ring-foreground/15 transition-transform duration-120 group-hover/swatch:scale-110",
                option.swatchClassName,
              )}
            />
          </span>
        </button>
      ))}
    </div>
  );
}

function LucideGrid({
  names,
  selectedName,
  colorClassName,
  onSelect,
}: {
  readonly names: ReadonlyArray<string>;
  readonly selectedName: string | null;
  readonly colorClassName: string;
  readonly onSelect: (name: string) => void;
}) {
  return (
    <div className="grid grid-cols-8 gap-0.5">
      {names.map((name) => {
        const isSelected = selectedName === name;
        return (
          <button
            key={name}
            type="button"
            aria-label={iconLabel(name)}
            aria-pressed={isSelected}
            className={cn(OPTION_CELL_CLASS_NAME, isSelected && colorClassName)}
            style={
              isSelected
                ? {
                    backgroundColor: "color-mix(in srgb, currentColor 13%, transparent)",
                    boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 30%, transparent)",
                  }
                : undefined
            }
            onClick={() => onSelect(name)}
          >
            <PickerIcon name={name} />
          </button>
        );
      })}
    </div>
  );
}

function LucideTabPane({
  state,
  savedIcon,
  paletteOpen,
  onTogglePalette,
  onSelectColor,
  onSelectIcon,
}: {
  readonly state: ThreadGroupIconEditorState;
  readonly savedIcon: string | null;
  readonly paletteOpen: boolean;
  readonly onTogglePalette: () => void;
  readonly onSelectColor: (color: ProjectIconColor) => void;
  readonly onSelectIcon: (iconName: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [query, setQuery] = useState("");
  const matches = filterProjectIconNames(query);
  const selectedLucideName = state.selectedIcon?.kind === "lucide" ? state.selectedIcon.name : null;
  const colorClassName = projectIconColorClassName(state.browseColor);
  const swatchClassName =
    PROJECT_ICON_COLORS.find((option) => option.value === state.browseColor)?.swatchClassName ??
    PROJECT_ICON_COLORS[0]!.swatchClassName;
  // Keep a saved or selected icon outside the curated categories visible at the top.
  const currentOutsidePresets = [...new Set([selectedLucideName, savedIcon])].filter(
    (name): name is string => name !== null && !matches.includes(name),
  );

  return (
    <>
      <div className="flex items-center gap-1.5">
        <div className="relative flex min-w-0 flex-1 items-center">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute start-2.5 size-3.5 text-muted-foreground"
          />
          <input
            type="text"
            role="searchbox"
            value={query}
            aria-label={gt`Search Lucide icons`}
            placeholder={gt`Search icons...`}
            autoComplete="off"
            className={cn(SOFT_FIELD_CLASS_NAME, "ps-8 pe-7")}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229)
                return;
              if (!query && !event.repeat) return;
              event.stopPropagation();
              setQuery("");
            }}
          />
          {query ? (
            <button
              type="button"
              aria-label={gt`Clear search`}
              className="absolute end-1.5 flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
              onClick={() => setQuery("")}
            >
              <XIcon className="size-3" />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          aria-label={gt`Icon color`}
          aria-expanded={paletteOpen}
          className={cn(
            "flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-transparent bg-foreground/5 px-2.5 text-muted-foreground outline-none transition-colors hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            paletteOpen && "border-ring/50 bg-foreground/8 text-foreground",
          )}
          onClick={onTogglePalette}
        >
          <span
            className={cn(
              "size-3 rounded-full ring-1 ring-inset ring-foreground/15",
              swatchClassName,
            )}
          />
          <ChevronDownIcon
            aria-hidden
            className={cn("size-3 transition-transform duration-150", paletteOpen && "rotate-180")}
          />
        </button>
      </div>

      {paletteOpen ? (
        <div className="rounded-lg bg-foreground/5 px-2 py-1.5">
          <ColorSwatchGrid
            selectedColor={state.browseColor}
            ariaLabel={gt`Icon color`}
            className="gap-x-0.5 gap-y-1"
            onSelect={onSelectColor}
          />
        </div>
      ) : null}

      <div className="min-h-0 flex-1">
        <ScrollArea scrollFade>
          <div className="space-y-2.5 p-0.5">
            {query.trim() ? (
              matches.length > 0 ? (
                <LucideGrid
                  names={matches}
                  selectedName={selectedLucideName}
                  colorClassName={colorClassName}
                  onSelect={onSelectIcon}
                />
              ) : (
                <p className="py-10 text-center text-xs text-muted-foreground">
                  <T>No icons found.</T>
                </p>
              )
            ) : (
              <>
                {currentOutsidePresets.length > 0 ? (
                  <section>
                    <SectionHeading>
                      <T>Current</T>
                    </SectionHeading>
                    <LucideGrid
                      names={currentOutsidePresets}
                      selectedName={selectedLucideName}
                      colorClassName={colorClassName}
                      onSelect={onSelectIcon}
                    />
                  </section>
                ) : null}
                {PROJECT_ICON_CATEGORIES.map((category) => (
                  <section key={category.icons[0]} aria-label={m(category.label)}>
                    <SectionHeading>{m(category.label)}</SectionHeading>
                    <LucideGrid
                      names={category.icons}
                      selectedName={selectedLucideName}
                      colorClassName={colorClassName}
                      onSelect={onSelectIcon}
                    />
                  </section>
                ))}
              </>
            )}
          </div>
        </ScrollArea>
      </div>
    </>
  );
}

function EmojiTabPane({
  selectedEmoji,
  onSelectEmoji,
}: {
  readonly selectedEmoji: string | null;
  readonly onSelectEmoji: (emoji: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const lower = trimmed.toLowerCase();
  const pastedEmoji = extractFirstEmoji(trimmed);

  const filteredCategories = PROJECT_EMOJI_CATEGORIES.map((category) => ({
    label: category.label,
    emojis: trimmed
      ? category.emojis.filter((option) => {
          if (option.emoji === trimmed || option.emoji === pastedEmoji) return true;
          const localized = m(option.label).toLowerCase();
          if (localized.includes(lower)) return true;
          const source =
            typeof option.label === "string"
              ? option.label.toLowerCase()
              : mSource(option.label).toLowerCase();
          return source.includes(lower);
        })
      : category.emojis,
  })).filter((category) => category.emojis.length > 0);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && (query || event.repeat)) {
      event.stopPropagation();
      setQuery("");
      return;
    }
    if (event.key === "Enter" && pastedEmoji !== null) {
      event.preventDefault();
      onSelectEmoji(pastedEmoji);
    }
  };

  return (
    <>
      <div className="relative flex items-center">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute start-2.5 size-3.5 text-muted-foreground"
        />
        <input
          type="text"
          role="searchbox"
          value={query}
          aria-label={gt`Search or paste an emoji`}
          placeholder={gt`Search or paste an emoji...`}
          autoComplete="off"
          className={cn(SOFT_FIELD_CLASS_NAME, "ps-8 pe-7")}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
        />
        {query ? (
          <button
            type="button"
            aria-label={gt`Clear search`}
            className="absolute end-1.5 flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
            onClick={() => setQuery("")}
          >
            <XIcon className="size-3" />
          </button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1">
        <ScrollArea scrollFade>
          <div className="space-y-2.5 p-0.5">
            {pastedEmoji !== null ? (
              <button
                type="button"
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg bg-foreground/5 px-2.5 py-1.5 text-left transition-colors hover:bg-foreground/10"
                onClick={() => onSelectEmoji(pastedEmoji)}
              >
                <span className="flex items-center gap-2">
                  <span className="text-lg leading-none">{pastedEmoji}</span>
                  <span className="text-xs font-medium text-foreground">
                    <T>Use pasted emoji</T>
                  </span>
                </span>
                <span className="text-2xs text-muted-foreground">
                  <T>Apply</T>
                </span>
              </button>
            ) : null}

            {filteredCategories.length === 0 && pastedEmoji === null ? (
              <div className="flex flex-col items-center justify-center gap-1 py-10 text-center text-xs text-muted-foreground">
                <p>
                  <T>No matching emojis.</T>
                </p>
                <p>
                  <T>Paste any emoji here to use it.</T>
                </p>
              </div>
            ) : (
              filteredCategories.map((category) => (
                <section key={category.emojis[0]?.emoji} aria-label={m(category.label)}>
                  <SectionHeading>{m(category.label)}</SectionHeading>
                  <div className="grid grid-cols-8 gap-0.5">
                    {category.emojis.map((option) => {
                      const isSelected = selectedEmoji === option.emoji;
                      return (
                        <button
                          key={option.emoji}
                          type="button"
                          aria-label={m(option.label)}
                          aria-pressed={isSelected}
                          className={cn(
                            OPTION_CELL_CLASS_NAME,
                            "text-lg leading-none",
                            isSelected &&
                              "bg-foreground/10 text-foreground ring-1 ring-inset ring-foreground/15",
                          )}
                          onClick={() => onSelectEmoji(option.emoji)}
                        >
                          {option.emoji}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))
            )}
          </div>
        </ScrollArea>
      </div>
    </>
  );
}

function MonogramTabPane({
  state,
  defaultMonogram,
  onInputChange,
  onApplyBadge,
  onSelectColor,
}: {
  readonly state: ThreadGroupIconEditorState;
  readonly defaultMonogram: string;
  readonly onInputChange: (raw: string) => void;
  readonly onApplyBadge: () => void;
  readonly onSelectColor: (color: ProjectIconColor) => void;
}) {
  const gt = useGT();
  const validMonogram = normalizeValidMonogram(state.monogramInput);
  const previewText =
    validMonogram ??
    (state.selectedIcon?.kind === "monogram" ? state.selectedIcon.text : defaultMonogram);

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex items-center gap-3.5 pt-1.5">
        <button
          type="button"
          disabled={validMonogram === null}
          aria-label={gt`Use monogram icon`}
          className="flex size-14 shrink-0 cursor-pointer items-center justify-center rounded-xl outline-none transition-transform duration-120 hover:scale-105 active:scale-95 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:hover:scale-100 disabled:active:scale-100"
          onClick={onApplyBadge}
        >
          <ProjectMonogram text={previewText} color={state.browseColor} className="size-13.5" />
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          <input
            type="text"
            value={state.monogramInput}
            aria-label={gt`Letters`}
            placeholder={defaultMonogram}
            aria-describedby="bottega-group-monogram-hint"
            aria-invalid={validMonogram === null}
            autoComplete="off"
            className={cn(
              SOFT_FIELD_CLASS_NAME,
              "px-2.5 font-mono text-sm font-semibold",
              validMonogram === null &&
                "border-destructive/60 bg-destructive/6 focus:border-destructive focus:ring-destructive/20",
            )}
            onChange={(event) => onInputChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229)
                return;
              event.preventDefault();
              onApplyBadge();
            }}
          />
          <p
            id="bottega-group-monogram-hint"
            className={cn(
              "mt-1.5 px-0.5 text-2xs",
              validMonogram === null ? "text-destructive-foreground" : "text-muted-foreground",
            )}
          >
            <T>One or two letters or numbers.</T>
          </p>
        </div>
      </div>

      <div>
        <SectionHeading>
          <T>Color</T>
        </SectionHeading>
        <ColorSwatchGrid
          selectedColor={state.browseColor}
          ariaLabel={gt`Icon color`}
          className="gap-x-0.5 gap-y-1.5 pt-0.5"
          onSelect={onSelectColor}
        />
      </div>
    </div>
  );
}

/**
 * Compact Edit group form: unified [Icon trigger + Group name input] row with a Style 2 Popover
 * picker (Icons, Emoji, and M-B Monogram). Tab switches only browse and never overwrite the active icon.
 */
export default function BottegaThreadGroupEditor(props: {
  readonly name: string;
  readonly onNameChange: (name: string) => void;
  readonly fallbackName: string;
  readonly icon: ProjectIconOverride | null | undefined;
  readonly onIconChange: (icon: ProjectIconOverride | null | undefined) => void;
}) {
  const gt = useGT();
  const initialIdentity = deriveProjectIdentity(props.fallbackName);
  const initialIcon = props.icon ?? undefined;
  const savedLucideIcon = initialIcon?.kind === "lucide" ? initialIcon.name : null;

  const [editorState, setEditorState] = useState<ThreadGroupIconEditorState>(() =>
    createThreadGroupIconEditorState({
      currentIcon: initialIcon,
      defaultColor: initialIdentity.color,
      defaultMonogram: initialIdentity.monogram,
    }),
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [identityRow, setIdentityRow] = useState<HTMLDivElement | null>(null);

  const commitState = (next: ThreadGroupIconEditorState) => {
    setEditorState(next);
    if (next.selectedIcon !== editorState.selectedIcon) {
      props.onIconChange(next.selectedIcon);
    }
  };

  const defaultMonogram = deriveProjectIdentity(props.name.trim() || props.fallbackName).monogram;
  const hasIcon = editorState.selectedIcon !== undefined;
  const tabs: ReadonlyArray<{ readonly value: ThreadGroupIconTab; readonly label: string }> = [
    { value: "lucide", label: gt`Icons` },
    { value: "emoji", label: gt`Emoji` },
    { value: "monogram", label: gt`Monogram` },
  ];

  return (
    <div ref={setIdentityRow} className="flex items-center gap-2.5">
      <Popover
        open={pickerOpen}
        onOpenChange={(nextOpen) => {
          setPickerOpen(nextOpen);
          if (!nextOpen) setPaletteOpen(false);
        }}
      >
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={gt`Choose group icon`}
              className="group relative flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-input bg-background text-foreground shadow-xs/5 outline-none transition-[border-color,background-color,box-shadow] hover:border-ring/50 hover:bg-accent/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/24 data-popup-open:border-ring data-popup-open:bg-accent/60 data-popup-open:ring-2 data-popup-open:ring-inset data-popup-open:ring-ring/24 sm:size-9 dark:bg-input/32"
            />
          }
        >
          <ThreadGroupIcon
            icon={editorState.selectedIcon}
            className={cn("size-5", !hasIcon && "text-muted-foreground/55")}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -end-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full border-2 border-popover bg-secondary text-muted-foreground transition-colors group-hover:bg-foreground group-hover:text-popover group-data-popup-open:bg-foreground group-data-popup-open:text-popover"
          >
            <PencilIcon className="size-2" strokeWidth={2.3} />
          </span>
        </PopoverTrigger>

        <PopoverPopup
          anchor={identityRow}
          side="bottom"
          align="start"
          sideOffset={8}
          padding="none"
          sticky
          animateContentResize={false}
          className="w-(--anchor-width) max-w-[calc(100vw-2rem)]"
        >
          <Tabs.Root
            value={editorState.browseTab}
            onValueChange={(value) => {
              if (value === "lucide" || value === "emoji" || value === "monogram") {
                setPaletteOpen(false);
                commitState(switchThreadGroupIconTab(editorState, value));
              }
            }}
            className="flex flex-col"
          >
            <div className="flex items-center justify-between gap-2 px-3 pt-2.5">
              <Tabs.List
                activateOnFocus
                aria-label={gt`Icon type`}
                className="inline-flex items-center gap-0.5"
              >
                {tabs.map((tab) => (
                  <Tabs.Tab
                    key={tab.value}
                    value={tab.value}
                    className="h-6.5 cursor-pointer rounded-md px-2.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-selected:bg-foreground/10 aria-selected:text-foreground"
                  >
                    {tab.label}
                  </Tabs.Tab>
                ))}
              </Tabs.List>

              <button
                type="button"
                disabled={!hasIcon}
                aria-label={gt`Remove icon`}
                className="flex size-6.5 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-25"
                onClick={() => {
                  setPaletteOpen(false);
                  commitState(removeThreadGroupIcon(editorState));
                }}
              >
                <TrashIcon className="size-3.5" />
              </button>
            </div>

            <Tabs.Panel
              value="lucide"
              className="flex h-70 flex-col gap-2.5 px-3 pt-2.5 pb-3 outline-none"
            >
              <LucideTabPane
                state={editorState}
                savedIcon={savedLucideIcon}
                paletteOpen={paletteOpen}
                onTogglePalette={() => setPaletteOpen((open) => !open)}
                onSelectColor={(color) => {
                  setPaletteOpen(false);
                  commitState(selectThreadGroupIconColor(editorState, color));
                }}
                onSelectIcon={(iconName) =>
                  commitState(selectThreadGroupLucideIcon(editorState, iconName))
                }
              />
            </Tabs.Panel>

            <Tabs.Panel
              value="emoji"
              className="flex h-70 flex-col gap-2.5 px-3 pt-2.5 pb-3 outline-none"
            >
              <EmojiTabPane
                selectedEmoji={
                  editorState.selectedIcon?.kind === "emoji" ? editorState.selectedIcon.emoji : null
                }
                onSelectEmoji={(emoji) =>
                  commitState(selectThreadGroupEmojiIcon(editorState, emoji))
                }
              />
            </Tabs.Panel>

            <Tabs.Panel
              value="monogram"
              className="flex h-70 flex-col gap-2.5 px-3 pt-2.5 pb-3 outline-none"
            >
              <MonogramTabPane
                state={editorState}
                defaultMonogram={defaultMonogram}
                onInputChange={(raw) =>
                  commitState(changeThreadGroupMonogramInput(editorState, raw))
                }
                onApplyBadge={() => commitState(applyThreadGroupMonogramIcon(editorState))}
                onSelectColor={(color) =>
                  commitState(selectThreadGroupIconColor(editorState, color))
                }
              />
            </Tabs.Panel>
          </Tabs.Root>
        </PopoverPopup>
      </Popover>

      <Input
        id="thread-group-name"
        size="lg"
        aria-label={gt`Group name`}
        placeholder={gt`Group name`}
        autoFocus
        value={props.name}
        maxLength={80}
        autoComplete="off"
        aria-invalid={props.name.trim() === ""}
        className="flex-1"
        onChange={(event) => props.onNameChange(event.currentTarget.value)}
      />
    </div>
  );
}
