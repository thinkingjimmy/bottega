/**
 * [INPUT]: Composer editor, appearance font stacks, and theme tokens.
 * [OUTPUT]: Editable prompt sample and compact examples of code and terminal text.
 * [POS]: Sample content for the Appearance typography previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ServerProviderSkill } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { type ReactNode, useRef, useState } from "react";
import { appearanceFontStack, DEFAULT_CODE_FONT_STACK } from "../../appearanceFonts";
import { DEFAULT_COMPOSER_PLACEHOLDER } from "../../composerPlaceholder";
import {
  ComposerPromptEditorTiptap as ComposerPromptEditor,
  type ComposerPromptEditorHandle,
} from "../ComposerPromptEditorTiptap";
import { EMPTY_COMPOSER_CONTEXT_RECORDS } from "../composerContextPresentation";

const PREVIEW_SKILLS: ReadonlyArray<ServerProviderSkill> = [
  { name: "frontend-design", path: ".agents/skills/frontend-design/SKILL.md", enabled: true },
];

const PROMPT_PREVIEW_TEXT =
  "Use $frontend-design to check " +
  "[surface.test.ts](apps/web/src/terminal/ghostty/surface.test.ts) for keyboard navigation.";

function noop() {}

// bottega: Use the interface size in its sample, even when the composer has a separate font.
export function PromptFontPreview({ interfaceFont = false }: { interfaceFont?: boolean }) {
  const gt = useGT();
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const [prompt, setPrompt] = useState(PROMPT_PREVIEW_TEXT);
  const [cursor, setCursor] = useState(PROMPT_PREVIEW_TEXT.length);
  return (
    <div className="rounded-md border border-border/70 bg-muted/40 px-2.5 py-1.5">
      <ComposerPromptEditor
        ariaLabel={gt("Prompt font preview")}
        editorRef={editorRef}
        value={prompt}
        cursor={cursor}
        contextRecords={EMPTY_COMPOSER_CONTEXT_RECORDS}
        skills={PREVIEW_SKILLS}
        disabled={false}
        placeholder={DEFAULT_COMPOSER_PLACEHOLDER}
        className="max-h-42 min-h-0 wrap-anywhere"
        {...(interfaceFont
          ? {
              containerClassName:
                "[--font-composer:var(--font-sans)] [--font-size-prompt:1rem] [--font-size-prompt-touch:1rem]",
            }
          : {})}
        onChange={(nextValue, nextCursor) => {
          setPrompt(nextValue);
          setCursor(nextCursor);
        }}
        onPaste={noop}
      />
    </div>
  );
}

function FontPreviewSample({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-md border border-border/70 bg-muted/40 px-2.5 py-2">
      <span className="shrink-0 text-2xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

// bottega: Short samples wrap inside the popover and use the selected font sizes.
export function CodeFontPreview() {
  const gt = useGT();
  return (
    <FontPreviewSample label={gt("Code", { $context: "sample of source code" })}>
      <code className="min-w-0 font-mono text-(length:--font-size-code) leading-snug wrap-anywhere text-(color:--code-foreground)">
        <span className="text-success-foreground">+</span>{" "}
        <span className="text-info-foreground">const</span> port ={" "}
        <span className="text-warning-foreground">4200</span>;{" "}
        <span className="text-muted-foreground">{"// 0O 1lI"}</span>
      </code>
    </FontPreviewSample>
  );
}

export function TerminalFontPreview({ family, size }: { family: string; size: number }) {
  const gt = useGT();
  return (
    <FontPreviewSample label={gt("Terminal")}>
      <code
        className="min-w-0 leading-snug wrap-anywhere text-(color:--terminal-foreground)"
        style={{ fontFamily: appearanceFontStack(family, DEFAULT_CODE_FONT_STACK), fontSize: size }}
      >
        <span className="text-success-foreground">❯</span> pnpm test{" "}
        <span className="text-success-foreground">✓ passed</span>
      </code>
    </FontPreviewSample>
  );
}
