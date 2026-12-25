/**
 * [INPUT]: The model combobox, provider toolbar, and virtualized list position.
 * [OUTPUT]: An expandable search field that preserves the current tab and scroll position.
 * [POS]: The fixed header above the model list in the desktop picker.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { LegendListRef } from "@legendapp/list/react";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useGT } from "gt-react";
import { SearchIcon, XIcon } from "~/bottega/icons";
import {
  type ComponentProps,
  type Dispatch,
  type SetStateAction,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  modelPickerModelKey,
  modelPickerSubProviderSectionKey,
} from "~/components/chat/modelPickerKeys";
import type { ModelEsque } from "~/components/chat/providerIconUtils";
import { Button } from "~/components/ui/button";
import { ComboboxInput, ComboboxSearchInput } from "~/components/ui/combobox";
import { cn } from "~/lib/utils";

export function useModelPickerSearch(
  docked: boolean,
  input: RefObject<HTMLInputElement | null>,
  list: RefObject<LegendListRef | null>,
  highlighted: RefObject<string | null>,
) {
  // An empty string is an open, unfiltered field. Only null collapses the header.
  const [value, setValue] = useState<string | null>(null);
  const open = docked && value !== null;
  const query = value ?? "";
  const filtering = query.trim() !== "";
  const anchor = useRef<{ key: string | null; offset?: number } | null>(null);
  const change = (next: string | null) => {
    if (docked && !filtering && next?.trim()) {
      anchor.current = { key: highlighted.current, offset: list.current?.getState().scroll ?? 0 };
    }
    setValue(next);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restore virtual focus after filtering replaces the rows
  useLayoutEffect(() => {
    const target = anchor.current;
    const rows = list.current;
    if (!target || !rows) return;
    if (filtering) {
      void rows.scrollToOffset({ offset: 0, animated: false });
      return;
    }
    anchor.current = null;
    const index = rows.getState().data.indexOf(target.key);
    if (target.offset !== undefined) {
      void rows.scrollToOffset({ offset: target.offset, animated: false });
    } else if (index >= 0) {
      void rows.scrollIndexIntoView({ index, animated: false });
    }
    if (index < 0 || !target.key) return;
    const selector = `[data-picker-key="${CSS.escape(target.key)}"]`;
    // Base UI has no setter for virtual focus. Use its row hover handler after the list commits,
    // keeping the input focused. WebKit ignores zero-delta moves during a scroll.
    queueMicrotask(() => {
      const row = input.current?.closest("[data-model-picker-content]")?.querySelector(selector);
      row?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, movementY: 1 }));
    });
  }, [filtering, input, list]);

  const close = () => {
    change(null);
    const field = input.current;
    if (field?.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches) field.blur();
    else field?.focus({ preventScroll: true });
  };

  const pick = (
    instanceId: ProviderInstanceId,
    slug: string,
    options: ReadonlyArray<ModelEsque>,
    controls: {
      setSelectedInstanceId: (id: ProviderInstanceId) => void;
      setExpandedLegacyInstances: Dispatch<SetStateAction<Set<ProviderInstanceId>>>;
      setExpandedSubProviderKeys: Dispatch<SetStateAction<Set<string>>>;
    },
  ) => {
    if (!open) return;
    if (filtering) {
      controls.setSelectedInstanceId(instanceId);
      const choice = options.find((option) => option.slug === slug);
      if (choice?.isLegacy)
        controls.setExpandedLegacyInstances((prev) => new Set(prev).add(instanceId));
      if (choice?.subProvider) {
        const key = modelPickerSubProviderSectionKey(instanceId, choice.subProvider);
        controls.setExpandedSubProviderKeys((prev) => new Set(prev).add(key));
      }
      anchor.current = { key: modelPickerModelKey(instanceId, slug) };
    }
    close();
  };
  const handleKey = (event: KeyboardEvent) => {
    const field = input.current;
    if (!docked || !field || event.altKey || event.ctrlKey || event.metaKey) return;
    const picker = field.closest("[data-model-picker-docked]");
    if (!picker || !event.composedPath().includes(picker)) return;
    if (event.key === "Escape" && open) {
      close();
    } else if (event.key === "/" && (!open || event.target !== field)) {
      change(query);
      field.focus({ preventScroll: true });
    } else if (event.target !== field && /^[a-z0-9]$/i.test(event.key)) {
      // Let the browser deliver the character to the field so the combobox highlights its first match.
      field.focus({ preventScroll: true });
      event.stopPropagation();
      return;
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  return { query, open, change, close, handleKey, pick };
}

export function ModelPickerHeader({
  providers,
  search,
  ref,
  ...props
}: Omit<ComponentProps<typeof ComboboxSearchInput>, "ref"> & {
  providers?: ReactNode;
  search: ReturnType<typeof useModelPickerSearch>;
  ref: RefObject<HTMLInputElement | null>;
}) {
  const gt = useGT();
  if (!providers) return <ComboboxSearchInput ref={ref} {...props} />;
  const { open, query, change, close } = search;
  const focus = () => ref.current?.focus({ preventScroll: true });
  return (
    <div className="relative flex h-12 shrink-0 items-center border-b border-border/70 bg-muted/40 px-2.5">
      <div
        inert={open}
        className={cn(
          "flex min-w-0 flex-1 max-w-[calc(100%-2.375rem)] transition-[opacity,translate] duration-200 ease-glide motion-reduce:transition-none",
          open && "-translate-x-1.5 opacity-0 duration-100",
        )}
      >
        {providers}
      </div>
      <div
        className={cn(
          "absolute end-2.5 isolate flex h-8 items-center overflow-hidden rounded-full border bg-popover text-muted-foreground shadow-xs transition-[width,border-color,box-shadow] duration-220 ease-glide motion-reduce:transition-none",
          open
            ? "w-[calc(100%-1.25rem)] border-border duration-250 focus-within:border-foreground/25 focus-within:ring-1 focus-within:ring-inset focus-within:ring-foreground/5"
            : "w-8 border-border/70 hover:border-foreground/20 has-focus-visible:border-foreground/25",
        )}
      >
        <span
          className={cn(
            "z-10 flex size-7.5 shrink-0 items-center justify-center transition-transform duration-200 ease-glide motion-reduce:transition-none",
            open && "pointer-events-none translate-x-0.5",
          )}
        >
          <Button
            variant="ghost-muted"
            size="icon-sm-pill"
            tabIndex={-1}
            aria-label={gt`Search models`}
            aria-expanded={open}
            aria-hidden={open}
            onClick={() => {
              change("");
              focus();
            }}
          >
            <SearchIcon className="size-4" />
          </Button>
        </span>
        {/* Keep the combobox mounted for type-to-search, composition, and list navigation. */}
        <div
          className={cn(
            "absolute inset-0 flex items-center transition-opacity motion-reduce:transition-none",
            open ? "px-7.5 delay-75 duration-150" : "pointer-events-none opacity-0 duration-75",
          )}
        >
          <ComboboxInput
            ref={ref}
            aria-label={props.placeholder}
            showTrigger={false}
            unstyled
            size="sm"
            className="flex w-full"
            onCompositionStart={() => change(query)}
            {...props}
          />
        </div>
        <span
          inert={!open}
          className={cn(
            "absolute end-0.5 flex size-6.5 items-center justify-center transition-[opacity,scale,rotate] duration-200 ease-glide motion-reduce:transition-none",
            !open && "scale-80 -rotate-45 opacity-0",
          )}
        >
          <Button
            size="icon-xs-pill"
            variant="ghost-muted"
            aria-label={query ? gt`Clear search` : gt`Close`}
            onClick={() => {
              if (!query) return close();
              change("");
              focus();
            }}
          >
            <XIcon className="size-3.5" />
          </Button>
        </span>
      </div>
    </div>
  );
}
