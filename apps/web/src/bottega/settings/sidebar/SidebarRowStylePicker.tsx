/**
 * [INPUT]: Sidebar choice labels and shared template sketches.
 * [OUTPUT]: Keyboard navigable illustrated choices for the organization and template.
 * [POS]: Appearance sidebar settings.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { ChevronRightIcon } from "lucide-react";
import { useMessages, type Msg } from "gt-react";
import { cn } from "~/lib/utils";
import { SIDEBAR_SKETCHES, type SidebarChoice } from "./sidebarRowPresets";

export function SidebarRowStylePicker<T extends SidebarChoice>({
  title,
  options,
  value,
  onSelect,
}: {
  readonly title: string;
  readonly options: readonly { id: T; label: string | Msg }[];
  readonly value: T;
  readonly onSelect: (id: T) => void;
}) {
  const m = useMessages();
  return (
    <RadioGroup
      aria-label={title}
      value={value}
      onValueChange={(next) => {
        const option = options.find((o) => o.id === next);
        if (option) onSelect(option.id);
      }}
      className={cn(
        "grid gap-1.5 @min-[28rem]/sidebar-card:gap-2.5",
        options.length === 3
          ? "grid-cols-[1fr_1.2fr_1.35fr] @min-[32rem]/sidebar-card:grid-cols-3"
          : "grid-cols-5",
      )}
    >
      {options.map(({ id, label }) => {
        const [primary, secondary] = SIDEBAR_SKETCHES[id];
        return (
          <Radio.Root
            key={id}
            render={<button type="button" />}
            nativeButton
            value={id}
            onClick={() => {
              if (id === "custom" && id === value) onSelect(id);
            }}
            className="flex min-h-[68px] min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-1 py-2 text-center text-xs leading-4 text-muted-foreground outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-checked:border-foreground data-checked:bg-muted data-checked:font-medium data-checked:text-foreground @min-[28rem]/sidebar-card:text-sm"
          >
            <svg
              width="56"
              height="24"
              viewBox="0 0 56 24"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={id === "custom" ? 1.3 : 2.6}
              aria-hidden
              className="max-w-full"
            >
              <path d={primary} strokeWidth={id === "projects" ? 1.7 : undefined} />
              <path opacity=".45" d={secondary} />
            </svg>
            <span className="max-w-full wrap-anywhere">
              {m(label)}
              {id === "custom" ? (
                <ChevronRightIcon aria-hidden className="ml-0.5 inline size-3 opacity-60" />
              ) : null}
            </span>
          </Radio.Root>
        );
      })}
    </RadioGroup>
  );
}
