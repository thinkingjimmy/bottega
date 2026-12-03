/**
 * [INPUT]: Device fonts, the downloadable catalog, settings preview components, and overlay primitives.
 * [OUTPUT]: Grouped font selection with a candidate preview and a separate applied font.
 * [POS]: The grouped family control in Appearance settings.
 * [PROTOCOL]: Update this header when making changes.
 */

import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { useGT } from "gt-react";
import { CheckIcon, DownloadIcon, LoaderCircleIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import {
  appearanceFontStack,
  DEFAULT_CODE_FONT_STACK,
  DEFAULT_SANS_FONT_STACK,
  displayFontFamily,
  isFontFamilyAvailable,
  isMonospaceFamily,
} from "../../appearanceFonts";
import {
  discoverInstalledFonts,
  useFontEnumeration,
} from "../../components/settings/FontFamilyPicker";
import { Button } from "../../components/ui/button";
import {
  Combobox,
  ComboboxItem,
  ComboboxListVirtualized,
  ComboboxSearchInput,
} from "../../components/ui/combobox";
import { Popover, PopoverPopup, PopoverTrigger } from "../../components/ui/popover";
import { SelectButton } from "../../components/ui/select";
import {
  cachedRecommendedFonts,
  type FontKind,
  fontPreviewFamily,
  isDownloadableFont,
  loadRecommendedFont,
  recommendedFontFamilies,
} from "./recommendedFonts";

export type FontSampleRenderer = (family: string) => ReactNode;

function FontSample({
  family,
  kind,
  render,
}: {
  family: string;
  kind: FontKind;
  render: FontSampleRenderer;
}) {
  const style: CSSProperties & { "--font-mono"?: string; "--font-sans"?: string } =
    kind === "mono"
      ? { "--font-mono": appearanceFontStack(family, DEFAULT_CODE_FONT_STACK) }
      : { "--font-sans": appearanceFontStack(family, DEFAULT_SANS_FONT_STACK) };
  return (
    <div className="min-w-0" style={style}>
      {render(family)}
    </div>
  );
}

interface PickerProps {
  readonly ariaLabel: string;
  readonly defaultFamily: string;
  readonly selectedFamily: string;
  readonly kind: FontKind;
  readonly renderSample: FontSampleRenderer;
  readonly onSelect: (family: string) => void;
}

export function RecommendedFontPicker(props: PickerProps) {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const current = props.selectedFamily || props.defaultFamily;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) discoverInstalledFonts();
      }}
    >
      <PopoverTrigger aria-label={props.ariaLabel} render={<SelectButton size="sm" />}>
        {current}
      </PopoverTrigger>
      <PopoverPopup
        align="end"
        collisionAvoidance={{ align: "shift", fallbackAxisSide: "none" }}
        aria-label={props.ariaLabel}
        className="w-[min(31.8rem,calc(100vw-1.5rem))] max-w-(--available-width)"
        initialFocus={input}
        animateContentResize={false}
        padding="none"
      >
        {open && (
          <FontPickerContent
            {...props}
            key={current}
            current={current}
            input={input}
            onSelect={(family) => {
              props.onSelect(family);
              setOpen(false);
            }}
          />
        )}
      </PopoverPopup>
    </Popover>
  );
}

function FontPickerContent({
  defaultFamily,
  current,
  kind,
  renderSample,
  onSelect,
  input,
}: Omit<PickerProps, "ariaLabel" | "selectedFamily"> & {
  current: string;
  input: React.RefObject<HTMLInputElement | null>;
}) {
  const gt = useGT();
  const enumeration = useFontEnumeration();
  const [query, setQuery] = useState("");
  const [candidate, setCandidate] = useState(current);
  const [cached, setCached] = useState<ReadonlySet<string>>(() => new Set());
  const [status, setStatus] = useState<"ready" | "loading" | "download-error" | "invalid">("ready");
  const active = useRef(false);
  const list = useRef<LegendListRef | null>(null);
  const [listViewport, setListViewport] = useState<HTMLDivElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads the device cache and invalidates asynchronous selection when the picker closes.
  useEffect(() => {
    active.current = true;
    void cachedRecommendedFonts().then((families) => {
      if (active.current) setCached(families);
    });
    return () => {
      active.current = false;
    };
  }, []);

  const recommendations = new Set([defaultFamily, ...recommendedFontFamilies[kind]]);
  const normalizedRecommendations = new Set(
    [...recommendations].map((family) => family.toLowerCase()),
  );
  const trimmedQuery = query.trim();
  const needle = trimmedQuery.toLowerCase();
  const matches = (family: string) => family.toLowerCase().includes(needle);
  const recommended = [...recommendations].filter(matches);
  const installed = enumeration.status === "granted" ? enumeration.families : [];
  const system = installed.filter(
    (family) => matches(family) && !normalizedRecommendations.has(family.toLowerCase()),
  );
  if (enumeration.status !== "granted" && trimmedQuery && !normalizedRecommendations.has(needle)) {
    system.push(trimmedQuery);
  }
  const options = [...recommended, ...system];
  const isCurrent = candidate === current;
  const loading = status === "loading";
  const failed = status === "download-error";
  const comesFromCatalog = isDownloadableFont(candidate);
  const needsDownload = comesFromCatalog && !cached.has(candidate);

  const applyCandidate = async () => {
    if (loading || isCurrent) return;
    if (comesFromCatalog) {
      setStatus("loading");
      try {
        await loadRecommendedFont(candidate);
      } catch {
        if (active.current) setStatus("download-error");
        return;
      }
      if (!active.current) return;
    } else if (
      candidate !== defaultFamily &&
      ((!installed.includes(candidate) && !isFontFamilyAvailable(candidate)) ||
        (kind === "mono" && !isMonospaceFamily(candidate)))
    ) {
      setStatus("invalid");
      return;
    }
    onSelect(candidate === defaultFamily ? "" : candidate);
  };

  const option = (family: string, index: number) => (
    <ComboboxItem key={family} index={index} value={family} disabled={loading} hideIndicator>
      <div className="flex w-full min-w-0 items-center justify-between gap-2">
        <span
          className="min-w-0 truncate"
          style={{ fontFamily: displayFontFamily(fontPreviewFamily(family)) }}
        >
          {family}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
          {isDownloadableFont(family) ? (
            cached.has(family) ? (
              <span className="text-3xs">{gt("Downloaded")}</span>
            ) : (
              <DownloadIcon aria-hidden className="size-3.5" />
            )
          ) : null}
          {family === current && (
            <>
              <CheckIcon className="size-3.5" aria-hidden />
              <span className="sr-only">{gt("Current font")}</span>
            </>
          )}
        </span>
      </div>
    </ComboboxItem>
  );

  return (
    <Combobox
      inline
      open
      virtualized
      items={options}
      filteredItems={options}
      inputValue={query}
      value={candidate}
      onInputValueChange={(value, details) => {
        if (details.reason === "input-change") setQuery(value);
      }}
      onValueChange={(value) => {
        if (typeof value !== "string" || loading) return;
        setCandidate(value);
        setStatus("ready");
      }}
      onItemHighlighted={(_, details) => {
        if (details.reason !== "keyboard" || details.index < 0) return;
        if (details.index < recommended.length) {
          listViewport?.querySelectorAll('[role="option"]')[details.index]?.scrollIntoView({
            block: "nearest",
          });
        } else {
          void list.current?.scrollIndexIntoView?.({
            index: details.index - recommended.length,
            animated: false,
          });
        }
      }}
    >
      <div className="@container/font-picker flex h-[18.9rem] max-h-(--available-height) flex-col">
        <div className="shrink-0 pb-2">
          <ComboboxSearchInput
            ref={input}
            aria-label={gt("Search fonts")}
            placeholder={gt("Search fonts…")}
            maxLength={200}
          />
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] overflow-y-auto border-t border-border @min-[21rem]/font-picker:grid-cols-[minmax(0,3fr)_minmax(0,5fr)] @min-[21rem]/font-picker:grid-rows-[minmax(0,1fr)]">
          <div
            ref={setListViewport}
            className="h-24 min-w-0 overflow-y-auto border-b border-border @min-[21rem]/font-picker:h-auto @min-[21rem]/font-picker:border-e @min-[21rem]/font-picker:border-b-0"
          >
            <ComboboxListVirtualized>
              {recommended.length > 0 && (
                <div role="group" aria-label={gt("Recommended fonts")}>
                  <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                    {gt("Recommended fonts")}
                  </div>
                  {recommended.map(option)}
                </div>
              )}
              {(system.length > 0 || enumeration.status !== "granted") && (
                <div
                  role="group"
                  aria-label={gt("System fonts")}
                  className="mt-1 border-t border-border pt-1"
                >
                  <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                    {gt("System fonts")}
                  </div>
                  {system.length > 0 ? (
                    <LegendList<string>
                      ref={list}
                      data={system}
                      dataKey={query}
                      keyExtractor={(family) => family}
                      extraData={{
                        cached,
                        candidate,
                        current,
                        loading,
                        offset: recommended.length,
                      }}
                      renderItem={({ item, index }) => option(item, index + recommended.length)}
                      estimatedItemSize={32}
                      drawDistance={224}
                      scrollElement={listViewport}
                    />
                  ) : (
                    <p className="px-2 pt-1 pb-2 text-xs text-muted-foreground">
                      {gt("Type the name of an installed font.")}
                    </p>
                  )}
                </div>
              )}
              {options.length === 0 && enumeration.status === "granted" && (
                <p className="px-2 py-3 text-xs text-muted-foreground">{gt("No fonts found.")}</p>
              )}
            </ComboboxListVirtualized>
          </div>
          <div className="flex min-h-0 min-w-0 flex-col gap-2.5 p-3">
            <div className="min-h-0 space-y-2.5 overflow-y-auto">
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
                <h3 className="min-w-0 text-sm font-semibold wrap-anywhere">{candidate}</h3>
                <span className="text-xs text-muted-foreground">
                  {isCurrent
                    ? gt("Current font")
                    : gt("Preview", { $context: "button, opens a font sample" })}
                </span>
              </div>
              <FontSample family={fontPreviewFamily(candidate)} kind={kind} render={renderSample} />
            </div>
            <div className="mt-auto flex shrink-0 flex-col gap-2">
              {failed || status === "invalid" ? (
                <p role="alert" className="text-xs text-destructive">
                  {failed
                    ? gt("Download failed. The current font was kept.")
                    : kind === "mono"
                      ? gt("Choose an installed monospace font.")
                      : gt("Choose an installed font.")}
                </p>
              ) : null}
              <Button
                type="button"
                size="sm"
                disabled={isCurrent || loading}
                aria-busy={loading}
                onClick={() => void applyCandidate()}
              >
                {loading ? (
                  <LoaderCircleIcon
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                ) : null}
                {loading
                  ? gt("Downloading…")
                  : isCurrent
                    ? gt("Current font")
                    : failed
                      ? gt("Retry download")
                      : needsDownload
                        ? gt("Download and apply")
                        : gt("Apply font")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Combobox>
  );
}
