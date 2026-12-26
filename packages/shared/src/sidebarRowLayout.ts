export const SIDEBAR_ROW_LINES = ["top", "middle", "bottom", "hidden"] as const;
export type SidebarRowLine = (typeof SIDEBAR_ROW_LINES)[number];

// Ids are stored in client settings, so never rename one.
const SIDEBAR_ROW_ITEM_IDS = [
  "title",
  "projectIcon",
  "projectName",
  "environment",
  "branch",
  "terminals",
  // bottega: Show running simulators on the thread row's customizable metadata lane.
  "devices",
  "pullRequest",
  "issues",
  // Stored as "agents" from before it was named; it is the provider running the thread.
  "agents",
  "subagents",
  "time",
  "spacer",
] as const;
export type SidebarRowItemId = (typeof SIDEBAR_ROW_ITEM_IDS)[number];
export type SidebarRowItemForm = "wide" | "compact" | "truncate" | "wrap";

/**
 * Items with more than one look; the first form is the default. Environment and branch show as
 * icon and name ("wide") or icon only ("compact"); the title stays on one line ("truncate") or
 * wraps onto a second ("wrap").
 */
export const SIDEBAR_ROW_ITEM_FORMS: Partial<
  Record<SidebarRowItemId, ReadonlyArray<SidebarRowItemForm>>
> = {
  environment: ["wide", "compact"],
  branch: ["wide", "compact"],
  title: ["truncate", "wrap"],
};

/** Lines that may collapse when a thread has nothing for them; the top line always shows. */
export type SidebarRowCollapsibleLine = "middle" | "bottom";

export type StoredSidebarRowLayout = Readonly<Record<string, ReadonlyArray<string>>>;
export type DefaultStoredSidebarRowLayout = Readonly<
  Record<SidebarRowLine, ReadonlyArray<string>>
> & {
  readonly keep?: ReadonlyArray<SidebarRowCollapsibleLine>;
};

// Stored as "id" or "id:form". Spacers may repeat; every other item appears once.
// bottega: Start new workspaces with the single-line minimal thread row layout.
export const DEFAULT_STORED_SIDEBAR_ROW_LAYOUT: DefaultStoredSidebarRowLayout = {
  top: ["projectIcon", "title", "spacer", "time"],
  middle: [],
  bottom: [],
  hidden: [
    "projectName",
    "environment:wide",
    "branch:wide",
    "terminals",
    // bottega: Show running simulators on the thread row's customizable metadata lane.
    "devices",
    "subagents",
    "pullRequest",
    "issues",
    "agents",
  ],
};

// Every client receives the layout in server settings, so it stays small.
const MAX_SPACERS = 6;

/**
 * Why an agent's layout cannot be set, or null when it can. Unlike the clients' tolerant reading,
 * every item must be placed once, so the sidebar shows exactly what was asked for.
 */
export function sidebarRowLayoutProblem(layout: StoredSidebarRowLayout): string | null {
  if (Object.keys(layout).length === 0) return null;
  const lines: ReadonlyArray<string> = SIDEBAR_ROW_LINES;
  const placed = new Set<string>();
  let spacers = 0;
  for (const [line, values] of Object.entries(layout)) {
    if (line === "keep") {
      // Clients keep both lines or neither, so one alone would not mean what it says.
      const both = values.length === 2 && values.includes("middle") && values.includes("bottom");
      if (values.length > 0 && !both) {
        return '`keep` must be [] or ["middle", "bottom"].';
      }
      continue;
    }
    if (!lines.includes(line)) {
      return `"${line}" is not a line. Use ${[...lines, "keep"].join(", ")}.`;
    }
    for (const value of values) {
      const [id = "", form, extra] = value.split(":");
      if (!(SIDEBAR_ROW_ITEM_IDS as ReadonlyArray<string>).includes(id) || extra !== undefined) {
        return `"${value}" is not an item. Use ${SIDEBAR_ROW_ITEM_IDS.join(", ")}.`;
      }
      const forms = SIDEBAR_ROW_ITEM_FORMS[id as SidebarRowItemId] ?? [];
      if (form !== undefined && !(forms as ReadonlyArray<string>).includes(form)) {
        return forms.length > 0
          ? `"${id}" takes the forms ${forms.join(", ")}, not "${form}".`
          : `"${id}" has no forms.`;
      }
      if (id === "spacer") {
        if (line === "hidden") return "A spacer cannot be hidden. Leave it out.";
        if (++spacers > MAX_SPACERS) return `Use at most ${MAX_SPACERS} spacers.`;
        continue;
      }
      if (id === "title" && line === "hidden") return "The title cannot be hidden.";
      if (placed.has(id)) return `"${id}" appears more than once.`;
      placed.add(id);
    }
  }
  const missing = SIDEBAR_ROW_ITEM_IDS.filter((id) => id !== "spacer" && !placed.has(id));
  return missing.length > 0
    ? `Place every item. Missing: ${missing.join(", ")}. Put ones to hide in "hidden".`
    : null;
}

// bottega: Local edits stay on one device, while newer server layouts replace both templates.
/** What an agent needs to arrange sidebar thread rows. `t3_theme_read` returns it. */
export const SIDEBAR_ROW_LAYOUT_GUIDE = [
  "`sidebarRowLayout` arranges thread rows on web, desktop and mobile. `t3_theme_read` returns the last layout set here or the stock layout. It cannot read local edits.",
  `Lines: top, middle, bottom, and hidden. List each line's items left to right. Items: ${SIDEBAR_ROW_ITEM_IDS.join(", ")}.`,
  "Place every item once, except spacer, which may repeat and fills free space. The title cannot be hidden.",
  'Forms: write "id:form". environment and branch take wide (icon and name) or compact (icon only). title takes truncate (one line) or wrap.',
  '`keep: ["middle", "bottom"]` gives every row the same height. Without it, a line with nothing to show for a thread folds away.',
  "`agents` is the provider's logo. Mobile omits `terminals`. Hiding `time` hides idle timestamps. Active statuses remain visible.",
  "Each client applies a newer server layout once. It replaces both inbox and project templates, including saved custom layouts. `{}` restores each client's defaults. Later changes in Settings stay on that device.",
  "If the user wants to preserve their arrangement or change only one device, do not set a layout. Direct them to Settings → Appearance → Customize sidebar.",
].join("\n");
