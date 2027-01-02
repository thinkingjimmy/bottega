/**
 * [INPUT]: Standalone App identity, optional panel routes and the host's browser profile.
 * [OUTPUT]: Resizable workspace panel with persistent App tabs and independent browser tabs.
 * [POS]: Shared by installed, project and Browser Apps. Panel embeds bypass this layout.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppDetail, AppRef } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react";
import { AppWindow, Files, Globe2, Plus, X } from "lucide-react";
import {
  cloneElement,
  createContext,
  lazy,
  Suspense,
  useContext,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import { useBrowserDefaults } from "~/browser/browserDefaults";
import { RightPanelToggleIcon } from "~/bottega/composer/ThreadControlIcons";
import { RightPanelMaximizeControl } from "~/components/chat/PanelLayoutControls";
import { PreviewPanelShell } from "~/components/preview/PreviewPanelShell";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { PanelTabCloseButton } from "~/components/ui/panel-tab-close-button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Toggle } from "~/components/ui/toggle";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { useProject } from "~/state/entities";
import { BaseFilePane } from "../base/BaseFilePane";
import type { AppFrame } from "./AppFrame";
import { usePanelApps } from "./appNavigation";
import { AppPanelBrowser, appPreviewBridge, safePanelUrl } from "./browser/AppPanelBrowser";

const EmbeddedApp = lazy(async () => ({ default: (await import("./AppPage")).AppView }));
type Tab = { id: string; title: string } & (
  | { kind: "browser"; url: string; profileId: string }
  | { kind: "files" }
  | { kind: "app"; app: AppRef }
);
type Frame = ReactElement<ComponentProps<typeof AppFrame>>;
const ToggleContext = createContext<{ open: boolean; toggle: () => void } | null>(null);

export function AppPaneToggle() {
  const gt = useGT();
  const pane = useContext(ToggleContext);
  if (!pane) return null;
  return (
    <SharedTooltipTrigger
      label={gt`Toggle right panel`}
      side="bottom"
      render={
        <Toggle
          variant="ghost"
          size="sm"
          data-app-browser-panel-toggle=""
          data-right-panel-toggle=""
          aria-label={gt`Toggle right panel`}
          className="shrink-0 [-webkit-app-region:no-drag]"
          pressed={pane.open}
          onPressedChange={pane.toggle}
        />
      }
    >
      <RightPanelToggleIcon open={pane.open} />
    </SharedTooltipTrigger>
  );
}

function savedOpen(key: string, initial: boolean) {
  try {
    return (localStorage.getItem(key) ?? String(initial)) === "true";
  } catch {
    return initial;
  }
}

export function useAppPane(app: AppDetail, environmentId: EnvironmentId) {
  const key = "bottega:app-panel:" + JSON.stringify([environmentId, app.projectId, app.appId]);
  const [open, changeOpen] = useState(() =>
    savedOpen(key, app.manifest.panel?.initiallyOpen ?? false),
  );
  const [narrow, setNarrow] = useState(false);
  const [maximized, maximize] = useState(false);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [selected, select] = useState("pin-0");
  const { profileId } = useBrowserDefaults();
  function setOpen(value: boolean) {
    changeOpen(value);
    if (!value) maximize(false);
    try {
      localStorage.setItem(key, String(value));
    } catch {
      /* Session only. */
    }
  }
  function add(tab: Tab, background = false) {
    setTabs((prev) => (prev.some((item) => item.id === tab.id) ? prev : [...prev, tab]));
    if (!background) {
      select(tab.id);
      setOpen(true);
    }
  }
  function addBrowser(url = "", background = false) {
    if (url && !safePanelUrl(url)) return;
    add(
      {
        kind: "browser",
        id: "app-tab-" + SecureRandom.uuidV4Unsafe(),
        title: URL.parse(url)?.hostname ?? "",
        url,
        profileId,
      },
      background,
    );
  }
  function close(id: string) {
    const index = tabs.findIndex((tab) => tab.id === id);
    setTabs((prev) => prev.filter((tab) => tab.id !== id));
    if (selected === id) select(tabs[index + 1]?.id ?? tabs[index - 1]?.id ?? "pin-0");
  }
  return {
    key,
    app,
    environmentId,
    open,
    setOpen,
    narrow,
    maximized,
    maximize,
    covered: open && (narrow || maximized),
    observe: (el: HTMLDivElement) =>
      observeResize(el, (entries) => {
        const width = entries.at(-1)?.contentRect.width;
        if (width) setNarrow(width < 720);
      }),
    tabs,
    selected,
    select,
    add,
    addBrowser,
    close,
    title: (id: string, title: string) =>
      setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, title } : t))),
  };
}

type Pane = ReturnType<typeof useAppPane>;

function AppTools({
  pane,
  projectBound,
  empty,
}: {
  pane: Pane;
  projectBound: boolean;
  empty: boolean;
}) {
  const gt = useGT();
  const { environmentId, app } = pane;
  const project = useProject(projectBound ? scopeProjectRef(environmentId, app.projectId) : null);
  const apps = usePanelApps(project ? { environmentId, projectId: app.projectId } : undefined);
  const tools = [
    { id: "browser", icon: Globe2, title: gt`Browser`, run: () => pane.addBrowser() },
    ...(project?.workspaceRoot
      ? [
          {
            id: "files",
            icon: Files,
            title: gt`Files`,
            run: () => pane.add({ kind: "files", id: "files", title: gt`Files` }),
          },
        ]
      : []),
    ...apps.published
      .filter((other) => other.appId !== app.appId)
      .map((other) => ({
        id: "app-" + other.appId,
        icon: AppWindow,
        title: other.name,
        run: () =>
          pane.add({ kind: "app", id: "app-" + other.appId, title: other.name, app: other }),
      })),
  ];
  if (empty)
    return (
      <div className="m-auto flex w-56 max-w-full flex-col gap-1 p-3">
        {tools.map(({ id, icon: Icon, title, run }) => (
          <Button key={id} variant="ghost" className="justify-start" onClick={run}>
            <Icon className="size-4" />
            <span className="truncate">{title}</span>
          </Button>
        ))}
      </div>
    );
  return (
    <Menu>
      <MenuTrigger render={<Button size="icon-xs" variant="ghost" aria-label={gt`New tab`} />}>
        <Plus className="size-4" />
      </MenuTrigger>
      <MenuPopup align="end">
        {tools.map(({ id, icon: Icon, title, run }) => (
          <MenuItem key={id} onClick={run}>
            <Icon />
            {title}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

function FilesTab({ pane, id }: { pane: Pane; id: string }) {
  const [path, setPath] = useState<string | null>(null);
  const project = useProject(scopeProjectRef(pane.environmentId, pane.app.projectId));
  return project?.workspaceRoot ? (
    <BaseFilePane
      environmentId={pane.environmentId}
      projectId={pane.app.projectId}
      projectName={project.title}
      workspaceRoot={project.workspaceRoot}
      relativePath={path}
      onSelectPath={setPath}
      presentation="overlay"
      onClose={() => pane.close(id)}
    />
  ) : null;
}

export function AppPaneLayout({
  pane,
  children,
  frame,
  primary,
  workspaceActive = true,
  projectBound = false,
}: {
  pane: Pane;
  children: ReactNode;
  frame?: Frame | null | undefined;
  primary?: ReactNode;
  workspaceActive?: boolean;
  projectBound?: boolean;
}) {
  const gt = useGT();
  const { app, environmentId, open, selected, tabs, narrow, maximized } = pane;
  const pins = app.manifest.panel?.tabs ?? [];
  const headers = [
    ...(primary ? [{ id: "pin-0", title: app.manifest.browser?.panelTitle ?? gt`History` }] : []),
    ...pins.map((tab, index) => ({
      id: "pin-" + (index + Number(Boolean(primary))),
      title: tab.title,
    })),
    ...tabs,
  ];
  const toggle = () => pane.setOpen(!open);
  const close = () => pane.setOpen(false);
  const current = tabs.find((tab) => tab.id === selected);
  function tabContent(id: string, content: ReactNode) {
    return (
      <div
        key={id}
        data-app-panel-content={id}
        hidden={selected !== id}
        className={selected === id ? "relative flex min-h-0 min-w-0 flex-1 flex-col" : undefined}
      >
        {content}
      </div>
    );
  }
  return (
    <div
      ref={pane.observe}
      className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden [&:has([role=separator]:active)_iframe]:pointer-events-none [&:has([role=separator]:active)_webview]:pointer-events-none"
      data-app-workspace=""
      onMouseDown={(e) => {
        if (e.button === 3 || e.button === 4) e.preventDefault();
      }}
      onMouseUp={(e) => {
        if (primary && !(e.target as Element).closest("[data-app-tools]")) return;
        if (e.defaultPrevented || (e.button !== 3 && e.button !== 4)) return;
        e.preventDefault();
        if (
          current?.kind === "browser" &&
          open &&
          (e.target as Element).closest("[data-app-tools]")
        ) {
          const browser = appPreviewBridge;
          if (e.button === 3) void browser?.goBack(current.id);
          else void browser?.goForward(current.id);
        }
      }}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.key !== "Escape" || !open || primary) return;
        if (
          (e.target as Element).closest(
            "input,textarea,[contenteditable=true],[role=menu],[role=dialog]",
          )
        )
          return;
        e.preventDefault();
        close();
      }}
    >
      <div
        inert={pane.covered}
        className={cn(
          "relative flex min-h-0 min-w-0 flex-1 flex-col",
          pane.covered && "invisible absolute inset-0",
        )}
      >
        <ToggleContext value={{ open, toggle }}>{children}</ToggleContext>
      </div>
      <PreviewPanelShell
        mode="inline"
        workspaceArea
        open={open}
        maximized={pane.covered}
        defaultWidth={440}
        widthStorageKey={pane.key + ":width"}
      >
        <div data-app-tools="" className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border/70 px-2 [-webkit-app-region:no-drag]">
            <div
              role="tablist"
              className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
            >
              {headers.map((tab) => {
                const active = tab.id === selected;
                const pinned = !("kind" in tab);
                const title = tab.title || gt`Browser`;
                const Icon =
                  "kind" in tab && tab.kind === "browser"
                    ? Globe2
                    : "kind" in tab && tab.kind === "files"
                      ? Files
                      : AppWindow;
                return (
                  <div
                    key={tab.id}
                    className={cn(
                      "group/tab flex h-7 min-w-16 max-w-44 items-center gap-1.5 rounded-md px-2 text-xs",
                      active
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted/60",
                    )}
                  >
                    {!pinned && (
                      <PanelTabCloseButton label={gt`Close tab`} onClick={() => pane.close(tab.id)}>
                        <Icon className="size-3.5" />
                      </PanelTabCloseButton>
                    )}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={title}
                      className="h-full min-w-0 flex-1 cursor-pointer truncate text-start"
                      onClick={() => pane.select(tab.id)}
                    >
                      {title}
                    </button>
                  </div>
                );
              })}
            </div>
            <AppTools pane={pane} projectBound={projectBound} empty={false} />
            {!narrow && (
              <RightPanelMaximizeControl
                maximized={maximized}
                onToggle={() => pane.maximize(!maximized)}
                shortcutLabel={null}
              />
            )}
            <Button size="icon-xs" variant="ghost" aria-label={gt`Close panel`} onClick={close}>
              <X className="size-4" />
            </Button>
          </div>
          {!headers.length && <AppTools pane={pane} projectBound={projectBound} empty />}
          {primary && tabContent("pin-0", primary)}
          {frame &&
            pins.map(({ route }, index) => {
              const id = "pin-" + (index + Number(Boolean(primary)));
              return tabContent(
                id,
                cloneElement(frame, {
                  surface: "panel",
                  route,
                  active: workspaceActive && open && selected === id,
                  reportRoute: undefined,
                  onHeader: undefined,
                  browserBridge: undefined,
                  browserBridgeHandleRef: undefined,
                }),
              );
            })}
          {tabs.map((tab) => {
            const active = workspaceActive && open && selected === tab.id;
            if (tab.kind === "browser")
              return tabContent(
                tab.id,
                <AppPanelBrowser
                  id={tab.id}
                  profileId={tab.profileId}
                  initialUrl={tab.url}
                  environmentId={environmentId}
                  active={active}
                  workspaceActive={workspaceActive}
                  onTitle={(title) => pane.title(tab.id, title)}
                  onOpen={pane.addBrowser}
                />,
              );
            if (tab.kind === "files")
              return tabContent(tab.id, <FilesTab pane={pane} id={tab.id} />);
            return tabContent(
              tab.id,
              <Suspense>
                <EmbeddedApp
                  app={tab.app}
                  surface="panel"
                  environmentId={environmentId}
                  active={active}
                />
              </Suspense>,
            );
          })}
        </div>
      </PreviewPanelShell>
    </div>
  );
}

function Standalone({
  app,
  environmentId,
  ...props
}: {
  app: AppDetail;
  environmentId: EnvironmentId;
  children: ReactNode;
  frame?: Frame | null | undefined;
  projectBound?: boolean;
}) {
  const pane = useAppPane(app, environmentId);
  return <AppPaneLayout pane={pane} {...props} />;
}

export function StandaloneApp({
  embedded,
  ...props
}: ComponentProps<typeof Standalone> & { embedded?: boolean }) {
  if (embedded) return <>{props.children}</>;
  return (
    <Standalone
      key={JSON.stringify([props.environmentId, props.app.projectId, props.app.appId])}
      {...props}
    />
  );
}
