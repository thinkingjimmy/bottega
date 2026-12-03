/**
 * [INPUT]: Device font preferences, local and recommended fonts, font samples, and settings search.
 * [OUTPUT]: Typography cards for the font controls and the advanced appearance settings.
 * [POS]: Appearance settings rows for grouped font selection and separate prompt and terminal fonts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  DEFAULT_UNIFIED_SETTINGS,
  MAX_CODE_FONT_SIZE,
  MAX_INTERFACE_FONT_SIZE,
  MAX_PROMPT_FONT_SIZE,
  MAX_TERMINAL_FONT_SIZE,
  MIN_CODE_FONT_SIZE,
  MIN_INTERFACE_FONT_SIZE,
  MIN_PROMPT_FONT_SIZE,
  MIN_TERMINAL_FONT_SIZE,
} from "@t3tools/contracts/settings";
// bottega: Share the bundled defaults with the renderer.
import { BOTTEGA_DEFAULT_FONTS } from "@t3tools/shared/bottega/theme";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { EyeIcon, XIcon } from "lucide-react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { isMacPlatform } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Popover, PopoverClose, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import {
  isFontFamilyAvailable,
  isMonospaceFamily,
  resolveTerminalFontPreference,
  TYPOGRAPHY_ADVANCED_STORAGE_KEY,
} from "../../appearanceFonts";
// bottega: Use the grouped preview picker for interface and code fonts.
import {
  type FontSampleRenderer,
  RecommendedFontPicker,
} from "../../bottega/fonts/RecommendedFontPicker";
import type { FontKind } from "../../bottega/fonts/recommendedFonts";
import { CodeFontPreview, PromptFontPreview, TerminalFontPreview } from "./SettingsFontPreviews";
import { discoverInstalledFonts, FontFamilyPicker, useFontEnumeration } from "./FontFamilyPicker";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import {
  SettingResetButton,
  SettingsRow,
  SettingsSection,
  useSettingsSearchTargetId,
} from "./settingsLayout";
import {
  isAdvancedTypographyTarget,
  revealSettingsSearchTarget,
  useSearchableSetting,
} from "./settingsSearch";

function useFontDefaultFamilies() {
  const settings = useScopedSettings();
  return {
    sans: BOTTEGA_DEFAULT_FONTS.interface,
    code: BOTTEGA_DEFAULT_FONTS.mono,
    interfaceFamily: settings.fontFamilySans.trim() || BOTTEGA_DEFAULT_FONTS.interface,
  };
}

// bottega: The grouped font pickers render these samples for each candidate.
function renderInterfaceFontSample() {
  return <PromptFontPreview interfaceFont />;
}

function renderCodeFontSample() {
  return <CodeFontPreview />;
}

function renderMonospaceFontSample(size: number, family: string) {
  return (
    <div className="grid gap-2">
      <CodeFontPreview />
      <TerminalFontPreview family={family} size={size} />
    </div>
  );
}

function InterfaceFontRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const defaults = useFontDefaultFamilies();
  return (
    <FontFamilySettingsRow
      {...searchableSetting("interface-font")}
      resetLabel={gt("Reset interface font to default")}
      description={gt("Everything outside code blocks and the terminal.")}
      defaultFamily={defaults.sans}
      defaultValue={DEFAULT_UNIFIED_SETTINGS.fontFamilySans}
      value={settings.fontFamilySans}
      onValueChange={(fontFamilySans) => updateSettings({ fontFamilySans })}
      onReset={() =>
        updateSettings({
          fontFamilySans: DEFAULT_UNIFIED_SETTINGS.fontFamilySans,
          fontSizeInterface: DEFAULT_UNIFIED_SETTINGS.fontSizeInterface,
        })
      }
      size={{
        label: gt("Interface font size"),
        min: MIN_INTERFACE_FONT_SIZE,
        max: MAX_INTERFACE_FONT_SIZE,
        value: settings.fontSizeInterface,
        defaultValue: DEFAULT_UNIFIED_SETTINGS.fontSizeInterface,
        onChange: (fontSizeInterface) => updateSettings({ fontSizeInterface }),
      }}
      fontPicker={{ kind: "interface", renderSample: renderInterfaceFontSample }}
    />
  );
}

function PromptFontRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const defaults = useFontDefaultFamilies();
  return (
    <FontFamilySettingsRow
      {...searchableSetting("prompt-font")}
      resetLabel={gt("Reset prompt font to default")}
      description={gt("Only the box you write prompts in. Mono works well here.")}
      defaultFamily={defaults.interfaceFamily}
      defaultValue={DEFAULT_UNIFIED_SETTINGS.fontFamilyComposer}
      value={settings.fontFamilyComposer}
      onValueChange={(fontFamilyComposer) => updateSettings({ fontFamilyComposer })}
      onReset={() =>
        updateSettings({
          fontFamilyComposer: DEFAULT_UNIFIED_SETTINGS.fontFamilyComposer,
          fontSizePrompt: DEFAULT_UNIFIED_SETTINGS.fontSizePrompt,
        })
      }
      size={{
        label: gt("Prompt font size"),
        min: MIN_PROMPT_FONT_SIZE,
        max: MAX_PROMPT_FONT_SIZE,
        value: settings.fontSizePrompt,
        defaultValue: DEFAULT_UNIFIED_SETTINGS.fontSizePrompt,
        onChange: (fontSizePrompt) => updateSettings({ fontSizePrompt }),
      }}
      preview={<PromptFontPreview />}
    />
  );
}

function CodeFontRow({
  title,
  resetLabel,
  description,
  preview,
}: {
  title?: string;
  resetLabel?: string;
  description?: string;
  preview?: FontSampleRenderer;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const defaults = useFontDefaultFamilies();
  return (
    <FontFamilySettingsRow
      {...searchableSetting("code-font")}
      {...(title !== undefined ? { title } : {})}
      resetLabel={resetLabel ?? gt("Reset code font to default")}
      description={description ?? gt("Code blocks, diffs, and file previews.")}
      defaultFamily={defaults.code}
      defaultValue={DEFAULT_UNIFIED_SETTINGS.fontFamilyCode}
      value={settings.fontFamilyCode}
      onValueChange={(fontFamilyCode) => updateSettings({ fontFamilyCode })}
      onReset={() =>
        updateSettings({
          fontFamilyCode: DEFAULT_UNIFIED_SETTINGS.fontFamilyCode,
          fontSizeCode: DEFAULT_UNIFIED_SETTINGS.fontSizeCode,
        })
      }
      requireMonospace
      size={{
        label: gt("Code font size"),
        min: MIN_CODE_FONT_SIZE,
        max: MAX_CODE_FONT_SIZE,
        value: settings.fontSizeCode,
        defaultValue: DEFAULT_UNIFIED_SETTINGS.fontSizeCode,
        onChange: (fontSizeCode) => updateSettings({ fontSizeCode }),
      }}
      fontPicker={{ kind: "mono", renderSample: preview ?? renderCodeFontSample }}
    />
  );
}

function TerminalFontRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const defaults = useFontDefaultFamilies();
  return (
    <FontFamilySettingsRow
      {...searchableSetting("terminal-font")}
      resetLabel={gt("Reset terminal font to default")}
      description={gt("Terminal output, independent from code blocks and diffs.")}
      defaultFamily={defaults.code}
      defaultValue={DEFAULT_UNIFIED_SETTINGS.fontFamilyTerminal}
      value={settings.fontFamilyTerminal}
      onValueChange={(fontFamilyTerminal) => updateSettings({ fontFamilyTerminal })}
      onReset={() =>
        updateSettings({
          fontFamilyTerminal: DEFAULT_UNIFIED_SETTINGS.fontFamilyTerminal,
          fontSizeTerminal: DEFAULT_UNIFIED_SETTINGS.fontSizeTerminal,
        })
      }
      requireMonospace
      size={{
        label: gt("Terminal font size"),
        min: MIN_TERMINAL_FONT_SIZE,
        max: MAX_TERMINAL_FONT_SIZE,
        value: settings.fontSizeTerminal,
        defaultValue: DEFAULT_UNIFIED_SETTINGS.fontSizeTerminal,
        onChange: (fontSizeTerminal) => updateSettings({ fontSizeTerminal }),
      }}
      preview={
        <TerminalFontPreview
          family={resolveTerminalFontPreference({
            advanced: true,
            code: settings.fontFamilyCode,
            terminal: settings.fontFamilyTerminal,
          })}
          size={settings.fontSizeTerminal}
        />
      }
    />
  );
}

function FontSmoothingRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  if (!isMacPlatform(navigator.platform)) return null;
  return (
    <SettingsRow
      {...searchableSetting("font-smoothing")}
      description={gt("Use thinner grayscale text smoothing instead of the macOS default.")}
      resetAction={
        settings.fontSmoothing !== DEFAULT_UNIFIED_SETTINGS.fontSmoothing ? (
          <SettingResetButton
            ariaLabel={gt("Reset font smoothing to default")}
            onClick={() =>
              updateSettings({ fontSmoothing: DEFAULT_UNIFIED_SETTINGS.fontSmoothing })
            }
          />
        ) : null
      }
      control={
        <Switch
          checked={settings.fontSmoothing}
          onCheckedChange={(checked) => updateSettings({ fontSmoothing: Boolean(checked) })}
          aria-label={gt("Font smoothing")}
        />
      }
    />
  );
}

function WordWrapRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...searchableSetting("word-wrap")}
      description={gt("Wrap long lines in code blocks, diffs, and file previews by default.")}
      resetAction={
        settings.wordWrap !== DEFAULT_UNIFIED_SETTINGS.wordWrap ? (
          <SettingResetButton
            ariaLabel={gt("Reset word wrapping to default")}
            onClick={() => updateSettings({ wordWrap: DEFAULT_UNIFIED_SETTINGS.wordWrap })}
          />
        ) : null
      }
      control={
        <Switch
          checked={settings.wordWrap}
          onCheckedChange={(checked) => updateSettings({ wordWrap: Boolean(checked) })}
          aria-label={gt("Wrap code, diffs, and file previews by default")}
        />
      }
    />
  );
}

function FontSettingsGroup() {
  return (
    <>
      <InterfaceFontRow />
      <PromptFontRow />
      <CodeFontRow />
      <TerminalFontRow />
    </>
  );
}

// bottega: The advanced card shares the persisted font mode with the main typography card.
function SeparateFontsRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const [separateFonts, setSeparateFonts] = useLocalStorage(
    TYPOGRAPHY_ADVANCED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  return (
    <SettingsRow
      {...searchableSetting("separate-fonts")}
      description={gt(
        "Set the prompt, code, and terminal fonts separately instead of one monospace font.",
      )}
      control={
        <Switch
          checked={separateFonts}
          onCheckedChange={(checked) => setSeparateFonts(Boolean(checked))}
          aria-label={gt("Separate fonts")}
        />
      }
    />
  );
}

function SimpleFontRows() {
  const gt = useGT();
  const settings = useScopedSettings();
  return (
    <>
      <InterfaceFontRow />
      <CodeFontRow
        title={gt("Monospace font")}
        resetLabel={gt("Reset monospace font to default")}
        description={gt("Code blocks, diffs, file previews, and the terminal.")}
        preview={renderMonospaceFontSample.bind(undefined, settings.fontSizeCode)}
      />
    </>
  );
}

export function TypographySection() {
  const gt = useGT();
  const [separateFonts] = useLocalStorage(TYPOGRAPHY_ADVANCED_STORAGE_KEY, false, Schema.Boolean);
  // A deep link or history step must persist the flag too: the terminal reads it, so advanced
  // rows without it would make terminal font edits do nothing. The rows follow the target
  // directly so its row mounts in the first commit; the target clears once handled.
  const searchTargetId = useSettingsSearchTargetId();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes the advanced typography flag to localStorage when a search target needs it
  useEffect(() => {
    if (searchTargetId !== null) revealSettingsSearchTarget(searchTargetId);
  }, [searchTargetId]);
  const showSeparateFonts =
    separateFonts || (searchTargetId !== null && isAdvancedTypographyTarget(searchTargetId));
  return (
    <SettingsSection id="typography" title={gt("Typography")}>
      {showSeparateFonts ? <FontSettingsGroup /> : <SimpleFontRows />}
    </SettingsSection>
  );
}

// bottega: Text behavior and font options live in the page-level advanced section.
export function AdvancedTypographySection() {
  const gt = useGT();
  return (
    <SettingsSection title={gt("Typography")}>
      <WordWrapRow />
      <SeparateFontsRow />
      <FontSmoothingRow />
    </SettingsSection>
  );
}

// bottega: The separate prompt and terminal controls preview the applied font at the row.
function FontPreview({ title, children }: { title: string; children: ReactNode }) {
  const gt = useGT();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const row = () => triggerRef.current?.closest('[data-slot="settings-row"]') ?? null;
  const label = gt("{title} preview", { title });

  return (
    <Popover
      onOpenChange={(open, details) => {
        if (open) return;
        const target =
          details.reason === "focus-out"
            ? (details.event as FocusEvent).relatedTarget
            : details.reason === "outside-press"
              ? details.event.target
              : null;
        const anchor = row();
        if (anchor === null || !(target instanceof Node)) return;
        if (
          anchor.contains(target) ||
          Array.from(anchor.querySelectorAll('[aria-expanded="true"][aria-controls]')).some(
            (control) =>
              document.getElementById(control.getAttribute("aria-controls")!)?.contains(target),
          )
        ) {
          details.cancel();
        }
      }}
    >
      <PopoverTrigger
        aria-label={label}
        render={<Button ref={triggerRef} size="compact" variant="ghost-muted" />}
      >
        <EyeIcon aria-hidden="true" />
        {gt("Preview", { $context: "button, opens a font sample" })}
      </PopoverTrigger>
      <PopoverPopup
        align="end"
        alignOffset={16}
        animateContentResize={false}
        anchor={row}
        className="w-[min(680px,calc(var(--anchor-width,100vw)-32px))] max-w-(--available-width)"
        collisionAvoidance={{ align: "shift", fallbackAxisSide: "none" }}
        padding="compact"
        sideOffset={6}
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle>{label}</PopoverTitle>
            <PopoverClose
              aria-label={gt("Close")}
              render={<Button size="icon-xs" variant="ghost-muted" />}
            >
              <XIcon aria-hidden="true" />
            </PopoverClose>
          </div>
          {children}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function FontFamilySettingsRow({
  id,
  title,
  resetLabel,
  description,
  defaultFamily,
  defaultValue,
  preview,
  fontPicker,
  value,
  onValueChange,
  onReset,
  requireMonospace = false,
  size,
}: {
  id?: string;
  title: string;
  resetLabel: string;
  description: string;
  defaultFamily: string;
  defaultValue: string;
  preview?: ReactNode;
  fontPicker?: { readonly kind: FontKind; readonly renderSample: FontSampleRenderer };
  value: string;
  onValueChange: (value: string) => void;
  onReset: () => void;
  requireMonospace?: boolean;
  size: {
    label: string;
    min: number;
    max: number;
    value: number;
    defaultValue: number;
    onChange: (v: number) => void;
  };
}) {
  const gt = useGT();
  const trimmed = value.trim();
  const [draft, setDraft] = useState(value);
  const [draftSettled, setDraftSettled] = useState(true);
  // Each pending commit remembers the value it was typed against, so one that outlives
  // an external change (hydration, reset, picker selection) drops its stale draft.
  const commitTimerRef = useRef<{ readonly id: number; readonly value: string } | null>(null);
  const cancelPendingCommit = () => {
    if (commitTimerRef.current !== null) window.clearTimeout(commitTimerRef.current.id);
    commitTimerRef.current = null;
  };
  // Bumped on every external value change, so a pending commit typed before one never lands,
  // even if the value has since changed back to what it was typed against.
  const [adopted, setAdopted] = useState({ value, generation: 0 });
  if (adopted.value !== value) {
    setAdopted({ value, generation: adopted.generation + 1 });
    if (draft.trim() !== value) setDraft(value);
    setDraftSettled(true);
  }
  const readAdoptedGeneration = useEffectEvent(() => adopted.generation);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the pending commit timer on unmount
  useEffect(
    () => () => {
      if (commitTimerRef.current !== null) window.clearTimeout(commitTimerRef.current.id);
    },
    [],
  );
  const acceptsFamily = (candidate: string) =>
    isFontFamilyAvailable(candidate) && (!requireMonospace || isMonospaceFamily(candidate));
  const draftTrimmed = draft.trim();
  const commitDraft = (next: string) => {
    setDraftSettled(true);
    const normalized = next.trim();
    if (normalized.length > 0 && !acceptsFamily(normalized)) return false;
    if (normalized !== value) onValueChange(normalized);
    return true;
  };
  const flushDraft = () => {
    const pending = commitTimerRef.current;
    cancelPendingCommit();
    const committed = pending !== null && pending.value === value && commitDraft(draft);
    if (committed || draftTrimmed === value) setDraft(draftTrimmed);
  };
  const draftPending = draftSettled && draftTrimmed.length > 0 && draftTrimmed !== trimmed;
  const resetToDefault = () => {
    cancelPendingCommit();
    setDraft(defaultValue);
    setDraftSettled(true);
    onReset();
  };
  const resetAction =
    value !== defaultValue || size.value !== size.defaultValue ? (
      <SettingResetButton ariaLabel={resetLabel} onClick={resetToDefault} />
    ) : null;
  const fontEnumeration = useFontEnumeration();
  const [inputFocused, setInputFocused] = useState(false);
  const familyLabel = gt("{title} family", { title });
  // bottega: Recommendations remain available when local enumeration is unavailable.
  const familyControl = fontPicker ? (
    <RecommendedFontPicker
      ariaLabel={familyLabel}
      defaultFamily={defaultFamily}
      selectedFamily={trimmed}
      kind={fontPicker.kind}
      renderSample={fontPicker.renderSample}
      onSelect={onValueChange}
    />
  ) : fontEnumeration.status === "granted" ? (
    <FontFamilyPicker
      ariaLabel={familyLabel}
      defaultFamily={defaultFamily}
      selectedFamily={trimmed}
      requireMonospace={requireMonospace}
      initialOpen={inputFocused}
      onSelect={onValueChange}
    />
  ) : (
    <Input
      size="sm"
      aria-label={familyLabel}
      aria-invalid={draftPending || undefined}
      autoCapitalize="off"
      autoComplete="off"
      className="min-w-0 flex-1"
      maxLength={200}
      onFocus={() => {
        setInputFocused(true);
        discoverInstalledFonts();
      }}
      onBlur={() => {
        setInputFocused(false);
        flushDraft();
      }}
      onChange={(event) => {
        const next = event.currentTarget.value;
        setDraft(next);
        setDraftSettled(false);
        cancelPendingCommit();
        const typedAgainst = value;
        const typedInGeneration = adopted.generation;
        commitTimerRef.current = {
          id: window.setTimeout(() => {
            commitTimerRef.current = null;
            if (readAdoptedGeneration() === typedInGeneration) commitDraft(next);
          }, 400),
          value: typedAgainst,
        };
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter") flushDraft();
        if (
          event.key === "Escape" &&
          (draftTrimmed !== trimmed || (!draftSettled && draft !== value))
        ) {
          // Discard uncommitted typing without closing the settings page,
          // which is what an unhandled Escape does.
          event.preventDefault();
          event.stopPropagation();
          cancelPendingCommit();
          setDraft(value);
          setDraftSettled(true);
        }
      }}
      placeholder={defaultFamily}
      spellCheck={false}
      value={draft}
    />
  );
  const control = (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto @min-[32rem]/settings-row:flex-nowrap">
      {/* bottega: Grouped font pickers already render their own preview. */}
      {preview !== undefined ? <FontPreview title={title}>{preview}</FontPreview> : null}
      <div className="min-w-36 flex-1 sm:w-44 sm:flex-none">{familyControl}</div>
      <Select
        value={String(size.value)}
        onValueChange={(next) => {
          if (typeof next !== "string") return;
          const parsed = Number(next);
          if (Number.isInteger(parsed) && parsed >= size.min && parsed <= size.max) {
            size.onChange(parsed);
          }
        }}
      >
        <SelectTrigger size="sm" className="w-24 min-w-0! shrink-0" aria-label={size.label}>
          <SelectValue>{size.value} px</SelectValue>
        </SelectTrigger>
        <SelectPopup align="end" alignItemWithTrigger={false}>
          {Array.from({ length: size.max - size.min + 1 }, (_, index) => size.min + index).map(
            (px) => (
              <SelectItem hideIndicator key={px} value={String(px)}>
                {px} px
              </SelectItem>
            ),
          )}
        </SelectPopup>
      </Select>
    </div>
  );
  return (
    <SettingsRow
      {...(id !== undefined ? { id } : {})}
      title={title}
      description={description}
      resetAction={resetAction}
      control={control}
    />
  );
}
