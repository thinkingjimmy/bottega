"use client";

/**
 * [INPUT]: Uses React state, localized thread projects and statuses, window modules, and product icons and wordmark.
 * [OUTPUT]: Exports the workspace with thread, Canvas Artifact, and Apps views and an optional phone mirror. Exports the shared window frame, sidebar, thread card, and thread header.
 * [POS]: Shared product window for the home preview and the Agents illustration.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState, type ReactNode } from "react";
import type { App, ArtifactBoard, Chat, DemoData, DemoSurface } from "@/lib/agents";
import { AgentLogo, BottegaWordmark, D, Stroke } from "../icons";
import { AppsGallery } from "./product-apps";
import { ProductComposer } from "./product-composer";
import { ProductArtifactPanel } from "./product-artifact-panel";
import { ProductSidebarFooter } from "./product-sidebar-footer";
import { ProductTranscript } from "./product-transcript";

const THREAD_STATUS_ICONS = {
  working: D.circleDashed,
  needsInput: D.messageCircleQuestion,
  done: D.circleCheck,
};

function Row({
  mark,
  title,
  on,
  onClick,
}: {
  mark: React.ReactNode;
  title: string;
  on?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="mark">{mark}</span>
      <span className="title">{title}</span>
    </>
  );
  return onClick ? (
    <button type="button" className="row" onClick={onClick} aria-pressed={on}>
      {body}
    </button>
  ) : (
    <div className="row">{body}</div>
  );
}

export function ThreadCard({
  chat,
  active,
  copy,
  onClick,
}: {
  chat: Chat;
  active: boolean;
  copy: DemoData["copy"]["chrome"];
  onClick?: () => void;
}) {
  const { project } = chat;
  const status = chat.question ? "needsInput" : chat.status ? "working" : "done";

  return (
    <button type="button" className="thread-card" aria-pressed={active} onClick={onClick}>
      <span className="thread-meta">
        <span className="thread-project">
          {project ? (
            <span className="thread-project-badge" data-color={project.color} aria-hidden="true">
              {project.initials}
            </span>
          ) : (
            <Stroke d={D.folder} size={14} />
          )}
          <span className="title">{project?.name ?? copy.noProject}</span>
        </span>
        <span className="thread-status" data-status={status}>
          <Stroke d={THREAD_STATUS_ICONS[status]} />
          {copy[status]}
        </span>
      </span>
      <span className="thread-heading">
        <span className="title">{chat.title}</span>
        <span className="thread-agent">
          <AgentLogo backend={chat.agent} size={14} />
        </span>
      </span>
    </button>
  );
}

export function ProductSidebar({
  chrome,
  footerCopy,
  interactiveFooter = false,
  previewTheme = null,
  onPreviewThemeChange,
  appsOn,
  onApps,
  children,
}: {
  chrome: DemoData["copy"]["chrome"];
  footerCopy?: DemoData["copy"]["sidebarFooter"];
  interactiveFooter?: boolean;
  previewTheme?: "light" | "dark" | null;
  onPreviewThemeChange?: (theme: "light" | "dark") => void;
  appsOn?: boolean;
  onApps?: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <div className="brand">
        <BottegaWordmark />
        <span className="icon-slot">
          <Stroke d={D.listFilter} size={16} width={1.8} />
        </span>
        <span className="icon-slot">
          <Stroke d={D.folderPlus} size={16} width={1.9} />
        </span>
        <span className="icon-slot">
          <Stroke d={D.search} size={16} width={1.9} />
        </span>
      </div>

      <div className="sidebar-nav">
        <Row mark={<Stroke d={D.squarePen} size={16} width={1.9} />} title={chrome.newThread} />
        <Row
          mark={<Stroke d={D.grid} size={16} width={1.9} />}
          title={chrome.apps}
          on={appsOn}
          onClick={onApps}
        />
      </div>

      <div className="sidebar-scroll">{children}</div>

      <div className="sidebar-settled">
        <span>{chrome.settled}</span>
        <span>0</span>
        <Stroke d={D.chevronRight} size={12} />
      </div>
      {interactiveFooter && footerCopy ? (
        <ProductSidebarFooter
          chrome={chrome}
          footerCopy={footerCopy}
          previewTheme={previewTheme}
          onPreviewThemeChange={onPreviewThemeChange}
        />
      ) : (
        <div className="sidebar-foot" aria-hidden="true">
          <span className="icon-slot" title={chrome.settings}>
            <Stroke d={D.settings} size={16} width={1.9} />
          </span>
          <span className="icon-slot" title={chrome.usage}>
            <Stroke d={D.chartColumn} size={16} width={1.9} />
          </span>
        </div>
      )}
    </>
  );
}

export function ProductWindowFrame({
  sidebar,
  children,
}: {
  sidebar: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="window">
      <aside className="win-sidebar">
        <div className="traffic" aria-hidden="true">
          <i style={{ background: "#FF5F57" }} />
          <i style={{ background: "#FEBC2E" }} />
          <i style={{ background: "#28C840" }} />
          <span className="icon-slot">
            <Stroke d={D.panelLeft} size={16} width={1.5} />
          </span>
        </div>
        {sidebar}
      </aside>
      <div className="win-workspace">{children}</div>
    </div>
  );
}

export function ProductThreadHeader({
  title,
  leading,
  actions,
  app = false,
}: {
  title: string;
  leading?: ReactNode;
  actions?: ReactNode;
  app?: boolean;
}) {
  return (
    <div className={app ? "win-head" : "win-head win-thread-head"}>
      {leading}
      <span className="win-title">{title}</span>
      <span className="win-actions">{actions}</span>
    </div>
  );
}

export function ProductWindow({
  pinnedModelPicker,
  surface,
  board = null,
  artifactLead,
  onSurface,
  renderMirror,
  onOpenApp,
  appOpen,
  appLead,
  previewTheme,
  onPreviewThemeChange,
  demo,
}: {
  pinnedModelPicker?: boolean;
  surface: DemoSurface;
  board?: ArtifactBoard | null;
  artifactLead?: boolean;
  onSurface?: (surface: DemoSurface, board?: ArtifactBoard | null) => void;
  renderMirror?: (chat: Chat) => ReactNode;
  /* 打开一只 App 得到的是一扇独立的窗，而那扇窗盖在这台机器之外——
     只有装得下第二扇窗的宿主（首屏那块桌面）给得出这只手。 */
  onOpenApp?: (app: App) => void;
  appOpen?: boolean;
  appLead?: boolean;
  previewTheme?: "light" | "dark" | null;
  onPreviewThemeChange?: (theme: "light" | "dark") => void;
  demo: DemoData;
}) {
  /* 一个 chat 的 agent/模型/档位是它自己的属性，不是选择器的局部状态：
     行首那枚 logo、页头那枚 logo、输入框那颗按钮读的都是这一个值，
     所以换 agent 时三处一起变，不必再有第二处去同步。 */
  const [chats, setChats] = useState<Chat[]>(demo.chats);
  const [openId, setOpenId] = useState(demo.chats[0].id);
  const isArtifact = surface === "artifact";
  const artifactOpen = isArtifact && !artifactLead;
  const activeChat = chats.find((chat) => chat.id === openId) ?? chats[0];
  const open = isArtifact ? chats[0] : activeChat;
  const isApp = surface === "app";
  const chrome = demo.copy.chrome;
  const openArtifact =
    onSurface && open.artifact
      ? (next: ArtifactBoard | null) => onSurface("artifact", next)
      : undefined;
  const closeArtifact = () => onSurface?.("chat");

  const patch = (turn: Partial<Chat>) =>
    setChats((current) =>
      current.map((chat) => (chat.id === open.id ? { ...chat, ...turn } : chat)),
    );

  const pick = (id: string) => {
    setOpenId(id);
    onSurface?.("chat");
  };

  const workspace = (
    <ProductWindowFrame
      sidebar={
        <ProductSidebar
          chrome={chrome}
          footerCopy={demo.copy.sidebarFooter}
          interactiveFooter={Boolean(onSurface)}
          previewTheme={previewTheme}
          onPreviewThemeChange={onPreviewThemeChange}
          appsOn={isApp}
          onApps={onSurface ? () => onSurface("app") : undefined}
        >
          {chats.map((chat) => (
            <ThreadCard
              key={chat.id}
              chat={chat}
              active={!isApp && chat.id === open.id}
              copy={chrome}
              onClick={() => pick(chat.id)}
            />
          ))}
        </ProductSidebar>
      }
    >
      <div className="win-main">
        <ProductThreadHeader
          title={isApp ? chrome.apps : open.title}
          app={isApp}
          leading={
            isApp ? (
              <Stroke d={D.grid} size={16} width={1.9} />
            ) : open.project ? (
              <span className="win-project">
                <span
                  className="thread-project-badge"
                  data-color={open.project.color}
                  aria-hidden="true"
                >
                  {open.project.initials}
                </span>
                <span className="win-project-name">{open.project.name}</span>
                <span className="win-project-separator" aria-hidden="true">
                  /
                </span>
              </span>
            ) : null
          }
          actions={
            isApp ? (
              <span className="icon-slot">
                <Stroke d={D.plus} size={16} width={1.9} />
              </span>
            ) : (
              <>
                <span className="icon-slot win-details">
                  <Stroke d={D.fileText} size={15} width={1.6} />
                </span>
                {!artifactOpen &&
                  (openArtifact ? (
                    <button
                      type="button"
                      className="icon-slot icon-btn"
                      aria-label={demo.copy.artifact.viewCanvas}
                      onClick={() => openArtifact(null)}
                    >
                      <Stroke d={D.panelRight} size={16} width={1.5} />
                    </button>
                  ) : (
                    <span className="icon-slot">
                      <Stroke d={D.panelRight} size={16} width={1.5} />
                    </span>
                  ))}
              </>
            )
          }
        />

        {isApp ? (
          <AppsGallery
            apps={demo.galleryApps}
            ready={chrome.ready}
            covered={appOpen === true}
            lead={appLead === true}
            onOpen={onOpenApp}
          />
        ) : (
          <>
            <ProductTranscript chat={open} onOpenArtifact={openArtifact} copy={chrome} />
            <ProductComposer
              key={open.id}
              chat={open}
              pinnedPicker={pinnedModelPicker}
              onPatch={patch}
              copy={demo.copy}
            />
          </>
        )}
      </div>

      {onSurface ? (
        <ProductArtifactPanel
          open={artifactOpen}
          board={board}
          onPick={(next) => onSurface("artifact", next)}
          onClose={closeArtifact}
          demo={demo}
        />
      ) : null}
    </ProductWindowFrame>
  );

  return (
    <>
      {workspace}
      {isApp ? null : renderMirror?.(activeChat)}
    </>
  );
}
