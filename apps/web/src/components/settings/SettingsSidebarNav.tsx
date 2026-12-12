/**
 * [INPUT]: Available settings destinations, the active route, and search results.
 * [OUTPUT]: Grouped settings navigation with a bordered search field and keyboard controls.
 * [POS]: Renders the settings sections in the web and desktop sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

// bottega: Apply the product feature policy at this entry point.
import { isVisibleSettingsPath } from "~/bottega/featureVisibility";
import { developerAppSettingsPaths } from "~/bottega/directory/settings/paths";
import { USAGE_SETTINGS_PATH } from "~/bottega/usage/settings";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
// bottega: Top Settings sidebar account card replacing Environments and Sharing & access rows.
import { SettingsSidebarConnectCard } from "~/bottega/connect/SettingsSidebarConnectCard";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
} from "react";
import {
  CircleAlertIcon,
  ArchiveIcon,
  FlaskConicalIcon,
  BotIcon,
  ChartNoAxesColumnIcon,
  PlugIcon,
  createLucideIcon,
  CalendarClockIcon,
  FileDiffIcon,
  FolderTreeIcon,
  GlobeIcon,
  InfoIcon,
  MessageSquareTextIcon,
  MessagesSquareIcon,
  PanelsTopLeftIcon,
  KeyboardIcon,
  KeyRoundIcon,
  MicIcon,
  PaletteIcon,
  SearchIcon,
  ServerIcon,
  Settings2Icon,
  ShieldCheckIcon,
  SmartphoneIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { resolveEventKeys } from "@t3tools/shared/keybindings";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT, useMessages, part, plural } from "gt-react";

import { mcpFailuresByEnvironmentAtom } from "../../state/presentation";
import { cn } from "../../lib/utils";
import { IssueGlyph } from "../issue/issuePresentation";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { PickerRowContent } from "../ui/picker-row-content";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarInput,
  useSidebar,
} from "../ui/sidebar";
import { scrollToSettingsTarget } from "./settingsLayout";
import { useSettingsSectionPrefetch } from "./useSettingsSectionPrefetch";
import {
  searchSettings,
  revealSettingsSearchTarget,
  settingsNavGroups,
  SETTINGS_NAV_LABELS,
  SETTINGS_SECTION_LABELS,
  type SettingsPath,
  type SettingsSearchItem,
} from "./settingsSearch";
import {
  useAvailableSettingsSearchItems,
  useHasMcpGatewayEnvironment,
  useHasSecretProvidersEnvironment,
} from "./useAvailableSettingsSearchItems";
import { handleSettingsSectionKeyDown } from "./settingsSectionNavigation";
import { workspaceAreaProps } from "../../lib/workspaceFocus";

const SnapShotIcon = createLucideIcon("snap-shot", [
  [
    "path",
    {
      d: "M8 3H6a3 3 0 0 0-3 3v2M16 3h2a3 3 0 0 1 3 3v2M21 16v2a3 3 0 0 1-3 3h-2M8 21H6a3 3 0 0 1-3-3v-2",
      key: "capture-frame",
    },
  ],
  ["rect", { width: "10", height: "8", x: "7", y: "8", rx: "2", key: "window" }],
  ["circle", { cx: "12", cy: "12", r: "1.5", key: "lens" }],
]);

const T3ConnectSidebarSignIn = lazy(() =>
  import("../clerk/T3ConnectSidebarSignIn").then((module) => ({
    default: module.T3ConnectSidebarSignIn,
  })),
);
const T3ConnectSidebarAvatar = lazy(() =>
  import("../clerk/T3ConnectSidebarSignIn").then((module) => ({
    default: module.T3ConnectSidebarAvatar,
  })),
);

const SETTINGS_SECTION_ICONS: Readonly<
  Record<SettingsPath, ComponentType<{ className?: string }>>
> = {
  [developerAppSettingsPaths["pull-requests"]]: PullRequestGlyph.pullRequest,
  [developerAppSettingsPaths.issues]: IssueGlyph.issue,
  "/settings/general": Settings2Icon,
  "/settings/diagnostics": WrenchIcon,
  "/settings/voice": MicIcon,
  "/settings/appearance": PaletteIcon,
  "/settings/chat": MessageSquareTextIcon,
  "/settings/diffs": FileDiffIcon,
  "/settings/projects": PanelsTopLeftIcon,
  "/settings/keybindings": KeyboardIcon,
  "/settings/snap-shot": SnapShotIcon,
  "/settings/providers": BotIcon,
  // bottega: Match the Usage shortcut in the workspace footer.
  [USAGE_SETTINGS_PATH]: ChartNoAxesColumnIcon,
  "/settings/tools": PlugIcon,
  "/settings/threads": MessagesSquareIcon,
  "/settings/browser": GlobeIcon,
  "/settings/devices": SmartphoneIcon,
  "/settings/scheduled-tasks": CalendarClockIcon,
  "/settings/worktrees": FolderTreeIcon,
  "/settings/connections": ServerIcon,
  "/settings/access": ShieldCheckIcon,
  "/settings/secrets": KeyRoundIcon,
  "/settings/maintenance": WrenchIcon,
  "/settings/labs": FlaskConicalIcon,
  "/settings/about": InfoIcon,
  "/settings/archived": ArchiveIcon,
};

// Detail pages without a nav entry highlight the page that links to them.
const SETTINGS_DETAIL_PAGE_PARENTS: Readonly<Record<string, SettingsPath>> = {
  "/settings/diagnostics": "/settings/maintenance",
  "/settings/open-source-licenses": "/settings/about",
};

function scrollResultIntoView(row: HTMLElement | null) {
  row?.scrollIntoView({ block: "nearest" });
}

function SettingsSectionIcon({ to }: { to: SettingsPath }) {
  const Icon = SETTINGS_SECTION_ICONS[to];
  return <Icon className="size-4 shrink-0 text-(--sidebar-icon-color)" />;
}

export function SettingsSidebarNav({ pathname }: { pathname: string }) {
  const gt = useGT();
  const m = useMessages();
  const navArea = workspaceAreaProps("settings-nav", 0, gt`Settings sections`);
  const navigate = useNavigate();
  const preloadSection = useSettingsSectionPrefetch();
  const currentHash = useLocation({ select: (location) => location.hash });
  const activePath = SETTINGS_DETAIL_PAGE_PARENTS[pathname] ?? pathname;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  // bottega: The nav lives in the app sidebar (a sheet on phones), so it has no compact rail.
  const { isMobile, setOpenMobile } = useSidebar();
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const [scrollActiveResult, setScrollActiveResult] = useState(true);
  const mcpIssues = useAtomValue(mcpFailuresByEnvironmentAtom);
  const searchableItems = useAvailableSettingsSearchItems();
  const navGroups = settingsNavGroups(
    useHasSecretProvidersEnvironment(),
    useHasMcpGatewayEnvironment(),
  );
  const results = searchSettings(query, searchableItems, m);
  const isSearching = query.trim().length > 0;
  const hasResults = results.length > 0;
  const maxResultIndex = Math.max(results.length - 1, 0);
  // Persist the clamp so a shrink-then-recover of results keeps the clamped highlight.
  if (activeResultIndex > maxResultIndex) {
    setScrollActiveResult(true);
    setActiveResultIndex(maxResultIndex);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the find and slash search shortcuts
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const eventKeys = resolveEventKeys(event);
      const isFindShortcut =
        eventKeys.has("f") && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
      // Shift is allowed only when the layout types "/" with it (German Shift+7); Shift on
      // the physical Slash key types "?" or "," instead.
      const isSlashShortcut =
        eventKeys.has("/") &&
        (event.key === "/" || !event.shiftKey) &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey;
      if (!isFindShortcut && !isSlashShortcut) return;

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ((isSlashShortcut &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)) ||
          target.closest(
            '[role="dialog"]:not([data-app-modal]), [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal]), [data-context-menu="true"], [data-keybinding-capture]',
          ) !== null)
      ) {
        return;
      }

      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  const handleSectionClick = (to: SettingsPath) => {
    closeMobileSidebar();
    void navigate({
      to,
      hash: "",
      replace: true,
      hashScrollIntoView: false,
    });
  };

  const clearSearch = () => {
    setQuery("");
    setScrollActiveResult(true);
    setActiveResultIndex(0);
  };
  const handleSearchResultClick = (item: SettingsSearchItem) => {
    // The narrow sheet closes after picking a result, so clear its query there.
    if (isMobile) clearSearch();
    closeMobileSidebar();
    const targetId = item.targetId ?? item.id;
    revealSettingsSearchTarget(targetId);
    if (pathname === item.to && currentHash.replace(/^#/, "") === targetId) {
      scrollToSettingsTarget(targetId);
      return;
    }
    void navigate({
      to: item.to,
      hash: targetId,
      replace: item.to.startsWith("/settings/"),
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true },
    });
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && (query || event.repeat)) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      return;
    }
    if (results.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (activeResultIndex + 1) % results.length;
      setScrollActiveResult(true);
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadSection(result.to);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = (activeResultIndex - 1 + results.length) % results.length;
      setScrollActiveResult(true);
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadSection(result.to);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const result = results[activeResultIndex];
      if (result) handleSearchResultClick(result);
    }
  };

  const handleNavKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (isSearching && event.target instanceof Node && event.currentTarget.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      searchInputRef.current?.focus();
    }
  };

  return (
    <nav
      {...navArea}
      role="navigation"
      onKeyDown={handleNavKeyDown}
      className="flex min-h-0 flex-1 flex-col text-sidebar-foreground"
    >
      <SidebarContent className="overflow-x-hidden">
        <SidebarGroup>
          <div className="flex flex-col gap-2">
            {/* bottega: Keep the search field visible on the dark sidebar in both focus states. */}
            <div className="flex h-8 items-center gap-2 rounded-md border border-border/60 bg-card px-2 text-sm font-medium text-sidebar-muted-foreground has-[input:focus]:border-black dark:border-input dark:has-[input:focus]:border-sidebar-muted-foreground/80 forced-colors:has-[input:focus-visible]:outline-1">
              <label className="flex h-full min-w-0 flex-1 cursor-text items-center gap-2">
                <SearchIcon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-sidebar-muted-foreground/80"
                />
                {/* Native search inputs clear on Escape even during IME composition. */}
                <SidebarInput
                  ref={searchInputRef}
                  nativeInput
                  type="text"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.currentTarget.value);
                    setScrollActiveResult(true);
                    setActiveResultIndex(0);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={gt`Search`}
                  aria-label={gt`Search settings`}
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={isSearching && hasResults}
                  aria-controls={isSearching && hasResults ? "settings-search-results" : undefined}
                  aria-activedescendant={
                    isSearching && results[activeResultIndex]
                      ? `settings-search-result-${results[activeResultIndex].id}`
                      : undefined
                  }
                  className="min-w-0 flex-1"
                />
              </label>
              {isSearching ? (
                <Button
                  type="button"
                  size="icon-micro"
                  variant="ghost-muted"
                  className="shrink-0"
                  aria-label={gt`Clear settings search`}
                  onClick={() => {
                    clearSearch();
                    searchInputRef.current?.focus();
                  }}
                >
                  <XIcon className="size-3" />
                </Button>
              ) : (
                <Kbd>/</Kbd>
              )}
            </div>
            {isSearching && results.length === 0 ? (
              <p
                role="status"
                className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground"
              >
                <T>No settings found</T>
              </p>
            ) : null}
            {isSearching ? (
              <SidebarMenu
                id={hasResults ? "settings-search-results" : undefined}
                role={hasResults ? "listbox" : undefined}
                aria-label={hasResults ? gt`Settings search results` : undefined}
              >
                {results.map((item, index) => (
                  <SidebarMenuItem
                    key={item.id}
                    role="presentation"
                    ref={
                      scrollActiveResult && index === activeResultIndex
                        ? scrollResultIntoView
                        : undefined
                    }
                  >
                    <SidebarMenuButton
                      id={`settings-search-result-${item.id}`}
                      role="option"
                      aria-selected={index === activeResultIndex}
                      tabIndex={-1}
                      size="sm"
                      isActive={index === activeResultIndex}
                      className="h-auto min-h-10"
                      onMouseMove={() => {
                        setScrollActiveResult(false);
                        setActiveResultIndex(index);
                      }}
                      onPointerEnter={() => preloadSection(item.to)}
                      onClick={() => handleSearchResultClick(item)}
                    >
                      <PickerRowContent
                        icon={<SettingsSectionIcon to={item.to} />}
                        title={
                          <span className="truncate text-sm font-medium text-sidebar-foreground">
                            {m(item.title)}
                          </span>
                        }
                        description={
                          <span className="truncate text-2xs text-sidebar-muted-foreground/75">
                            {m(SETTINGS_SECTION_LABELS[item.to])}
                          </span>
                        }
                      />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            ) : (
              <div className="flex flex-col gap-4">
                {/* bottega: Connect sits at the top of Settings as an account card below Search. */}
                <SettingsSidebarConnectCard
                  active={activePath === "/settings/access"}
                  onPreload={() => preloadSection("/settings/access")}
                  onSelect={() => handleSectionClick("/settings/access")}
                />
                <div onKeyDown={handleSettingsSectionKeyDown} className="flex flex-col gap-4">
                  {!isHidden("mcp-gateway") &&
                    mcpIssues.map(({ environmentId, label, failures }) => {
                      const count = new Set(
                        failures.map(({ definedBy, projectId, name }) =>
                          JSON.stringify([definedBy, projectId, name]),
                        ),
                      ).size;
                      const message = gt`${plural(
                        { count },
                        {
                          one: part`${{ count }} MCP server needs attention`,
                          other: part`${{ count }} MCP servers need attention`,
                        },
                      )}`;
                      return (
                        <SidebarMenu key={environmentId}>
                          <SidebarMenuItem>
                            <SidebarMenuButton
                              size="lg"
                              aria-label={mcpIssues.length > 1 ? `${message} (${label})` : message}
                              onClick={() => {
                                void navigate({
                                  to: "/settings/tools",
                                  search: { machine: environmentId },
                                  replace: true,
                                });
                              }}
                            >
                              <span className="shrink-0 text-warning">
                                <CircleAlertIcon className="size-4" />
                              </span>
                              <span className="min-w-0 text-xs">
                                <span className="block whitespace-normal leading-tight">
                                  {message}
                                </span>
                                {mcpIssues.length > 1 ? (
                                  <span className="block truncate text-muted-foreground">
                                    {label}
                                  </span>
                                ) : null}
                              </span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        </SidebarMenu>
                      );
                    })}
                  {/* bottega: Developer destinations use the same group and heading as Connections. */}
                  {navGroups
                    .map((group) => ({
                      ...group,
                      paths: group.paths.filter(
                        (path) =>
                          isVisibleSettingsPath(path) &&
                          !(isHidden("environments-page") && path === "/settings/access"),
                      ),
                    }))
                    .filter((group) => group.paths.length > 0)
                    .map((group, index) => (
                      <div key={group.heading} className="flex flex-col gap-1">
                        <h3
                          id={`settings-nav-group-${index}`}
                          className={cn(
                            "px-2 text-xs font-medium text-sidebar-muted-foreground/80",
                            group.headingHidden && "sr-only",
                          )}
                        >
                          {m(group.heading)}
                        </h3>
                        {/* The heading stays outside the group it names so NVDA does not read the name twice. */}
                        <div role="group" aria-labelledby={`settings-nav-group-${index}`}>
                          <SidebarMenu>
                            {group.paths.map((to) => {
                              const Icon = SETTINGS_SECTION_ICONS[to];
                              const isActive = activePath === to || activePath.startsWith(`${to}/`);
                              return (
                                <SidebarMenuItem key={to}>
                                  <SidebarMenuButton
                                    data-settings-section={to}
                                    aria-current={isActive ? "page" : undefined}
                                    isActive={isActive}
                                    onPointerEnter={() => preloadSection(to)}
                                    onFocus={() => preloadSection(to)}
                                    onClick={() => handleSectionClick(to)}
                                  >
                                    <Icon />
                                    <span className="truncate">{m(SETTINGS_NAV_LABELS[to])}</span>
                                  </SidebarMenuButton>
                                </SidebarMenuItem>
                              );
                            })}
                          </SidebarMenu>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        {/* bottega: The Bottega Connect account and its sign-in live in Settings → Sharing & access. */}
        {isHidden("connect-sidebar-account") ? null : (
          <>
            <Suspense fallback={null}>
              <T3ConnectSidebarSignIn />
            </Suspense>
            <Suspense fallback={null}>
              <T3ConnectSidebarAvatar />
            </Suspense>
          </>
        )}
      </SidebarFooter>
    </nav>
  );
}
