/**
 * [INPUT]: Live composer Design options context, project ./DESIGN.md availability, and chip removal handler.
 * [OUTPUT]: Interactive Design chip with an opaque cascading Mode + Style submenu (Option A).
 * [POS]: Renders the configurable Design chip inside the Web and Electron chat composer.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  BottegaDesignMode,
  BottegaDesignOptions,
  BottegaDesignStyle,
} from "@t3tools/contracts/bottega";
import {
  BOTTEGA_DESIGN_PRESET_LIST,
  PROJECT_DESIGN_FILENAME,
  defaultBottegaDesignStyle,
  resolveBottegaDesignOptions,
  updateBottegaDesignMode,
  updateBottegaDesignStyle,
} from "@t3tools/shared/bottega/designOptions";
import {
  BOTTEGA_DESIGN_COPY,
  BOTTEGA_DESIGN_MODE_LIST,
  formatBottegaDesignChipLabel,
  formatBottegaDesignModeLabel,
  formatBottegaDesignStyleSummary,
} from "@t3tools/shared/bottega/designOptionsCopy";
import { useGT, useMessages } from "gt-react";
import { ChevronDownIcon, XIcon } from "~/bottega/icons";
import { createContext, type ReactNode } from "react";
import { ContextChip, ContextChipAction, ContextChipLabel } from "~/components/ContextChip";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { cn } from "~/lib/utils";
import { DesignStyleSwatch } from "./DesignStyleSwatch";

export interface BottegaDesignChipContextValue {
  readonly editable: boolean;
  readonly designOptions: BottegaDesignOptions | null;
  readonly hasProjectDesignFile: boolean;
  readonly onChangeDesignOptions: (next: BottegaDesignOptions | null) => void;
}

export const BottegaDesignChipContext = createContext<BottegaDesignChipContextValue | null>(null);

export function DesignOptionsChipMenu({
  icon,
  designOptions,
  hasProjectDesignFile,
  onChangeDesignOptions,
  remove,
}: {
  readonly icon: ReactNode;
  readonly designOptions: BottegaDesignOptions | null;
  readonly hasProjectDesignFile: boolean;
  readonly onChangeDesignOptions: (next: BottegaDesignOptions | null) => void;
  readonly remove?: (() => void) | undefined;
}) {
  const gt = useGT();
  const translate = useMessages();
  const resolved = resolveBottegaDesignOptions(designOptions ?? undefined, hasProjectDesignFile);
  const defaultStyle = defaultBottegaDesignStyle(hasProjectDesignFile);
  const styleIsCustom = resolved.style !== defaultStyle;
  const chipLabel = formatBottegaDesignChipLabel(
    designOptions ?? undefined,
    hasProjectDesignFile,
    translate,
  );
  const styleSummary = formatBottegaDesignStyleSummary(resolved.style, translate);

  return (
    <ContextChip kind="skill">
      <Menu>
        <MenuTrigger
          render={
            <button
              type="button"
              data-bottega-design-chip-trigger=""
              aria-label={gt`${{ label: chipLabel }}: ${{ action: translate(BOTTEGA_DESIGN_COPY.configureAriaLabel) }}`}
              onMouseDown={(event) => event.stopPropagation()}
              className="group inline-flex min-w-0 max-w-full cursor-pointer items-center gap-0.5 rounded-sm font-medium text-current outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current"
            />
          }
        >
          {icon}
          <ContextChipLabel>{chipLabel}</ContextChipLabel>
          <ChevronDownIcon
            aria-hidden
            className="size-3.5 shrink-0 opacity-75 transition-transform group-aria-expanded:rotate-180"
          />
        </MenuTrigger>
        <MenuPopup
          surface="solid"
          side="top"
          align="start"
          sideOffset={6}
          data-bottega-design-menu=""
          className="w-68"
        >
          <MenuGroup>
            <MenuGroupLabel>{translate(BOTTEGA_DESIGN_COPY.modeHeading)}</MenuGroupLabel>
            <MenuRadioGroup
              value={resolved.mode}
              onValueChange={(next) =>
                onChangeDesignOptions(
                  updateBottegaDesignMode(
                    designOptions,
                    next as BottegaDesignMode,
                    hasProjectDesignFile,
                  ) ?? null,
                )
              }
            >
              {BOTTEGA_DESIGN_MODE_LIST.map((mode) => (
                <MenuRadioItem
                  key={mode.id}
                  value={mode.id}
                  closeOnClick
                  data-bottega-design-mode={mode.id}
                >
                  <span className="flex min-w-0 items-center justify-between gap-2 py-0.5">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm leading-tight">
                        {formatBottegaDesignModeLabel(mode.id, translate)}
                      </span>
                      <span className="text-2xs leading-snug whitespace-normal text-muted-foreground">
                        {translate(mode.subtitle)}
                      </span>
                    </span>
                    <MenuRadioItemIndicator />
                  </span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuGroup>

          <MenuSeparator />

          <MenuSub>
            <MenuSubTrigger data-bottega-design-style-trigger="">
              <DesignStyleSwatch designStyle={resolved.style} />
              <span className="min-w-0 flex-1 truncate">
                {translate(BOTTEGA_DESIGN_COPY.styleHeading)}
              </span>
              <span
                className={cn(
                  "max-w-24 shrink-0 truncate text-xs",
                  styleIsCustom ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {styleSummary}
              </span>
            </MenuSubTrigger>
            <MenuSubPopup
              surface="solid"
              sideOffset={4}
              data-bottega-design-style-menu=""
              className="w-64"
            >
              <MenuRadioGroup
                value={resolved.style}
                onValueChange={(next) =>
                  onChangeDesignOptions(
                    updateBottegaDesignStyle(
                      designOptions,
                      next as BottegaDesignStyle,
                      hasProjectDesignFile,
                    ) ?? null,
                  )
                }
              >
                <MenuRadioItem
                  value="project"
                  disabled={!hasProjectDesignFile}
                  closeOnClick
                  data-bottega-design-style="project"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <DesignStyleSwatch designStyle="project" />
                    <span className="min-w-0 flex-1 truncate">
                      {translate(BOTTEGA_DESIGN_COPY.projectPresetLabel)}
                    </span>
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      {hasProjectDesignFile
                        ? PROJECT_DESIGN_FILENAME
                        : translate(BOTTEGA_DESIGN_COPY.projectPresetNotFound)}
                    </span>
                    <MenuRadioItemIndicator />
                  </span>
                </MenuRadioItem>

                <MenuRadioItem value="none" closeOnClick data-bottega-design-style="none">
                  <span className="flex min-w-0 items-center gap-2">
                    <DesignStyleSwatch designStyle="none" />
                    <span className="min-w-0 flex-1 truncate">
                      {translate(BOTTEGA_DESIGN_COPY.noneLabel)}
                    </span>
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      {translate(BOTTEGA_DESIGN_COPY.noneSubtitle)}
                    </span>
                    <MenuRadioItemIndicator />
                  </span>
                </MenuRadioItem>

                <MenuSeparator />

                <MenuGroup>
                  <MenuGroupLabel>
                    {translate(BOTTEGA_DESIGN_COPY.builtinPresetsHeading)}
                  </MenuGroupLabel>
                  {BOTTEGA_DESIGN_PRESET_LIST.map((preset) => (
                    <MenuRadioItem
                      key={preset.id}
                      value={preset.id}
                      closeOnClick
                      data-bottega-design-style={preset.id}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <DesignStyleSwatch designStyle={preset.id} />
                        <span className="min-w-0 flex-1 truncate">{preset.label}</span>
                        <MenuRadioItemIndicator />
                      </span>
                    </MenuRadioItem>
                  ))}
                </MenuGroup>
              </MenuRadioGroup>
            </MenuSubPopup>
          </MenuSub>
        </MenuPopup>
      </Menu>
      {remove ? (
        <ContextChipAction
          aria-label={gt`Remove ${{ label: chipLabel }}`}
          onClick={() => {
            onChangeDesignOptions(null);
            remove();
          }}
        >
          <XIcon aria-hidden />
        </ContextChipAction>
      ) : null}
    </ContextChip>
  );
}
