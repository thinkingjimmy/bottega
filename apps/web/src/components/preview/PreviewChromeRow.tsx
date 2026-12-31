/**
 * [INPUT]: Browser navigation state, an optional profile, an address field ref, and preview actions.
 * [OUTPUT]: PreviewChromeRow, the browser's address and action bar.
 * [POS]: Sits above the page viewport in PreviewView.
 * [PROTOCOL]: Update this header when making changes.
 */
// bottega: Align the browser address bar with the shared Multi-column card subheader seam.
import { MULTI_COLUMN_BROWSER_CHROME_CLASS } from "~/bottega/panel/insetPanelFrame";
// bottega: Keep load feedback inside the address field.
import { useBrowserLoadProgress } from "~/bottega/panel/useBrowserLoadProgress";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ExternalLink,
  Glasses,
  MousePointerClick,
  PictureInPicture2,
  UserRound,
} from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useId,
  useState,
} from "react";
import { T, useGT } from "gt-react";

import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { preloadThreadPreviewMiniPlayer } from "./ThreadPreviewMiniPlayerHost";

interface Props {
  url: string;
  loading: boolean;
  // bottega: A failed request ends the loading state without completing the progress bar.
  loadSucceeded: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  refreshDisabled: boolean;
  inputDisabled?: boolean | undefined;
  /** Owned by the caller so its shortcut handler can focus the address bar directly. */
  urlInputRef: RefObject<HTMLInputElement | null>;
  onBack: () => void;
  onForward: () => void;
  onRefresh: () => void;
  onStopLoading: () => void;
  onSubmit: (url: string) => void;
  onOpenInBrowser?: (() => void) | undefined;
  onCapture?: ((record: boolean) => void) | undefined;
  captureDisabled?: boolean | undefined;
  recording?: boolean | undefined;
  onPictureInPicture?: (() => void) | undefined;
  pictureInPicture?: boolean | undefined;
  pictureInPictureDisabled?: boolean | undefined;
  onPickElement?: (() => void) | undefined;
  pickActive?: boolean | undefined;
  pickDisabled?: boolean | undefined;
  pickDisabledReason?: string | undefined;
  profile?:
    | {
        name: string;
        incognito: boolean;
        label?: ReactNode;
        location?: string | null | undefined;
        badgeIcon?: ReactNode;
      }
    | undefined;
  trailingActions?: ReactNode;
}

const NOOP = () => {};

export function PreviewChromeRow({
  url,
  loading,
  // bottega: Pass the outcome through to the indicator.
  loadSucceeded,
  canGoBack,
  canGoForward,
  refreshDisabled,
  inputDisabled,
  urlInputRef: inputRef,
  onBack,
  onForward,
  onRefresh,
  onStopLoading,
  onSubmit,
  onOpenInBrowser,
  onCapture,
  captureDisabled,
  recording,
  onPictureInPicture,
  pictureInPicture,
  pictureInPictureDisabled,
  onPickElement,
  pickActive,
  pickDisabled,
  pickDisabledReason,
  profile,
  trailingActions,
}: Props) {
  const gt = useGT();
  const profileDescriptionId = useId();
  const ProfileIcon = profile?.incognito ? Glasses : UserRound;
  const [draft, setDraft] = useState(url);
  const [inputFocused, setInputFocused] = useState(false);
  // bottega: Delay visual feedback without delaying the Stop action.
  const load = useBrowserLoadProgress(loading, loadSucceeded, onStopLoading);

  const submit = (event?: FormEvent | KeyboardEvent) => {
    event?.preventDefault();
    const next = draft.trim();
    if (next.length === 0) return;
    onSubmit(next);
    inputRef.current?.blur();
  };

  return (
    <div className="relative shrink-0">
      <form
        onSubmit={submit}
        // bottega: Center the controls above the content frame and align the bottom seam inside Multi-column cards.
        className={cn(
          "flex h-10 items-center gap-1 bg-background px-2",
          MULTI_COLUMN_BROWSER_CHROME_CLASS,
        )}
      >
        <div className="flex items-center gap-0.5" role="group" aria-label={gt`Navigation`}>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={canGoBack ? onBack : NOOP}
                  disabled={!canGoBack}
                  aria-label={gt({ context: "browser navigation" })`Back`}
                  type="button"
                />
              }
            >
              <ArrowLeft />
            </TooltipTrigger>
            <TooltipPopup>
              <T context="browser navigation">Back</T>
            </TooltipPopup>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={canGoForward ? onForward : NOOP}
                  disabled={!canGoForward}
                  aria-label={gt({ context: "browser navigation" })`Forward`}
                  type="button"
                />
              }
            >
              <ArrowRight />
            </TooltipTrigger>
            <TooltipPopup>
              <T context="browser navigation">Forward</T>
            </TooltipPopup>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  // bottega: Cancel without filling the remaining part of the bar.
                  onClick={refreshDisabled ? NOOP : loading ? load.stop : onRefresh}
                  disabled={refreshDisabled}
                  aria-label={
                    loading ? gt({ context: "stop loading the page" })`Stop` : gt`Refresh`
                  }
                  type="button"
                />
              }
            >
              {/* bottega: Show one moving indicator and a stationary Stop icon. */}
              {load.icon}
            </TooltipTrigger>
            <TooltipPopup>
              {loading ? gt({ context: "stop loading the page" })`Stop` : gt`Refresh`}
            </TooltipPopup>
          </Tooltip>
        </div>

        {/* bottega: Match the viewport border and fit the profile inside the address field. */}
        <InputGroup variant="subtle" className="@container/address group/address h-7 flex-1">
          {profile ? (
            <InputGroupAddon align="inline-start" className="shrink-0">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span className="inline-flex items-center gap-1.5 border-e border-border/70 pe-2 text-xs font-medium text-muted-foreground" />
                  }
                >
                  <ProfileIcon aria-hidden="true" className="size-3.5 shrink-0" />
                  <span
                    id={profileDescriptionId}
                    className="hidden max-w-24 truncate @min-[14rem]/address:block"
                    dir={textDirection(profile.name)}
                  >
                    {profile.name}
                  </span>
                  {profile.badgeIcon}
                  {profile.location === null || profile.location === undefined ? null : (
                    <span className="sr-only">, {profile.location}</span>
                  )}
                </TooltipTrigger>
                <TooltipPopup>{profile.label ?? profile.name}</TooltipPopup>
              </Tooltip>
            </InputGroupAddon>
          ) : null}
          <Tooltip>
            <TooltipTrigger
              render={
                <InputGroupInput
                  ref={inputRef}
                  value={inputFocused ? draft : url}
                  onChange={(event) => setDraft(event.target.value)}
                  onFocus={() => {
                    setDraft(url);
                    setInputFocused(true);
                    queueMicrotask(() => inputRef.current?.select());
                  }}
                  onBlur={() => {
                    setInputFocused(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) {
                      // A trusted Enter would still submit the form implicitly.
                      if (event.key === "Enter") event.preventDefault();
                      if (event.key === "Escape") event.stopPropagation();
                      return;
                    }
                    if (event.key === "Enter") submit(event);
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      setDraft(url);
                      inputRef.current?.blur();
                    }
                  }}
                  placeholder={gt`Search or enter URL`}
                  aria-label={gt`Search or enter URL`}
                  aria-describedby={profile ? profileDescriptionId : undefined}
                  data-workspace-focus-default
                  spellCheck={false}
                  disabled={inputDisabled}
                  data-preview-url-input
                  size="sm"
                />
              }
            />
          </Tooltip>
          {onOpenInBrowser && !inputFocused ? (
            <InputGroupAddon align="inline-end">
              {}
              <span className="pointer-events-none flex opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover/address:pointer-events-auto group-hover/address:opacity-100">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={onOpenInBrowser}
                        aria-label={gt`Open in system browser`}
                        type="button"
                      />
                    }
                  >
                    <ExternalLink />
                  </TooltipTrigger>
                  <TooltipPopup>
                    <T>Open in system browser</T>
                  </TooltipPopup>
                </Tooltip>
              </span>
            </InputGroupAddon>
          ) : null}
          {/* bottega: Follow the address field's bottom edge, including when it resizes. */}
          {load.progress}
        </InputGroup>

        {onPickElement ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant={pickActive ? "secondary" : "ghost"}
                  size="icon-xs"
                  onClick={pickDisabled ? undefined : onPickElement}
                  aria-disabled={pickDisabled || undefined}
                  aria-description={
                    pickDisabled && pickDisabledReason ? pickDisabledReason : undefined
                  }
                  aria-label={pickActive ? gt`Cancel annotation` : gt`Annotate preview`}
                  aria-pressed={pickActive ? "true" : "false"}
                  type="button"
                />
              }
            >
              <MousePointerClick className={cn(pickActive && "text-primary")} />
            </TooltipTrigger>
            <TooltipPopup>
              {pickDisabled && pickDisabledReason
                ? pickDisabledReason
                : pickActive
                  ? gt`Cancel annotation (Esc)`
                  : gt`Annotate elements, regions, and drawings`}
            </TooltipPopup>
          </Tooltip>
        ) : null}
        {onCapture ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant={recording ? "secondary" : "ghost"}
                  size="icon-xs"
                  onClick={(event) => onCapture(event.shiftKey)}
                  aria-label={recording ? gt`Stop recording` : gt`Capture screenshot`}
                  type="button"
                  className="relative"
                  disabled={captureDisabled}
                />
              }
            >
              <Camera className={cn(recording && "text-destructive")} />
              {recording ? (
                <span className="absolute right-0.5 top-0.5 size-1.5 motion-safe:animate-status-pulse rounded-full bg-destructive" />
              ) : null}
            </TooltipTrigger>
            <TooltipPopup>
              {recording ? gt`Stop recording` : gt`Screenshot · Shift-click to record`}
            </TooltipPopup>
          </Tooltip>
        ) : null}
        {onPictureInPicture ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant={pictureInPicture ? "secondary" : "ghost"}
                  size="icon-xs"
                  onPointerEnter={
                    pictureInPictureDisabled ? undefined : preloadThreadPreviewMiniPlayer
                  }
                  onFocus={pictureInPictureDisabled ? undefined : preloadThreadPreviewMiniPlayer}
                  onClick={onPictureInPicture}
                  aria-label={
                    pictureInPicture ? gt`Close floating preview` : gt`Float preview over chat`
                  }
                  aria-pressed={pictureInPicture ? "true" : "false"}
                  type="button"
                  disabled={pictureInPictureDisabled}
                />
              }
            >
              <PictureInPicture2 className={cn(pictureInPicture && "text-primary")} />
            </TooltipTrigger>
            <TooltipPopup>
              {pictureInPicture ? gt`Close floating preview` : gt`Float preview over chat`}
            </TooltipPopup>
          </Tooltip>
        ) : null}
        {trailingActions}
      </form>
    </div>
  );
}
