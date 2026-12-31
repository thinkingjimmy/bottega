"use client";

/**
 * [INPUT]: Uses React state, localized thread projects and ages, window modules, dynamically loaded AppsGallery, and product icons and wordmark.
 * [OUTPUT]: Exports the workspace with thread, Canvas Artifact, and Apps views and an optional phone mirror. Exports the shared window frame, sidebar, project icon, minimal thread row, and thread header.
 * [POS]: Shared product window for the home preview and the Agents illustration.
 * [PROTOCOL]: Update this header when making changes.
 */

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import type { App, ArtifactBoard, Chat, DemoData, DemoSurface, Project } from "@/lib/agents";
import { BottegaWordmark, D, Stroke } from "../icons";
import { ProductComposer } from "./product-composer";
import { ProductArtifactPanel } from "./product-artifact-panel";
import { ProductSidebarFooter } from "./product-sidebar-footer";
import { ProductTranscript } from "./product-transcript";

function AppsGalleryLoading() {
  return (
    <div
      aria-busy="true"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: 16,
        padding: 16,
      }}
    >
      {[0, 1, 2, 3].map((slot) => (
        <div
          key={slot}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 10,
            padding: 16,
            borderRadius: 10,
            background: "var(--app-bg)",
            boxShadow: "0 0 0 1px color-mix(in srgb, var(--app-fg) 10%, transparent)",
          }}
        >
          <span className="sk" style={{ width: 96, height: 12 }} />
          <span className="sk" style={{ width: "68%", height: 11 }} />
          <span className="sk" style={{ width: "86%", height: 9 }} />
        </div>
      ))}
    </div>
  );
}

const AppsGallery = dynamic(() => import("./product-apps").then((mod) => mod.AppsGallery), {
  ssr: false,
  loading: AppsGalleryLoading,
});

export function ProjectIcon({ project }: { project: Project | null }) {
  if (project?.favicon) {
    return (
      <img
        src={project.favicon}
        alt=""
        aria-hidden="true"
        width={16}
        height={16}
        className="thread-project-favicon"
      />
    );
  }
  if (project) {
    return (
      <span className="thread-project-badge" data-color={project.color} aria-hidden="true">
        {project.initials}
      </span>
    );
  }
  return (
    <span className="thread-project-fallback" aria-hidden="true">
      <Stroke d={D.folder} size={14} width={1.8} />
    </span>
  );
}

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
  onClick,
}: {
  chat: Chat;
  active: boolean;
  onClick?: () => void;
}) {
  return (
    <button type="button" className="thread-card" aria-pressed={active} onClick={onClick}>
      <ProjectIcon project={chat.project} />
      <span className="title">{chat.title}</span>
      <span className="thread-time">{chat.age}</span>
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
          <Stroke d={D.folder} size={16} width={1.8} />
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
  chats: initialChats,
  pinnedModelPicker,
  surface,
  board = null,
  artifactLead,
  artifactSession = 0,
  onSurface,
  renderMirror,
  onOpenApp,
  onAppsGalleryReady,
  appOpen,
  appLead,
  previewTheme,
  onPreviewThemeChange,
  demo,
}: {
  chats?: Chat[];
  pinnedModelPicker?: boolean;
  surface: DemoSurface;
  board?: ArtifactBoard | null;
  artifactLead?: boolean;
  artifactSession?: number;
  onSurface?: (surface: DemoSurface, board?: ArtifactBoard | null) => void;
  renderMirror?: (chat: Chat) => ReactNode;
  /* 打开一只 App 得到的是一扇独立的窗，而那扇窗盖在这台机器之外——
     只有装得下第二扇窗的宿主（首屏那块桌面）给得出这只手。 */
  onOpenApp?: (app: App) => void;
  onAppsGalleryReady?: () => void;
  appOpen?: boolean;
  appLead?: boolean;
  previewTheme?: "light" | "dark" | null;
  onPreviewThemeChange?: (theme: "light" | "dark") => void;
  demo: DemoData;
}) {
  /* 一个 chat 的 agent/模型/档位是它自己的属性，不是选择器的局部状态：
     行首那枚 logo、页头那枚 logo、输入框那颗按钮读的都是这一个值，
     所以换 agent 时三处一起变，不必再有第二处去同步。 */
  const sourceChats = initialChats ?? demo.chats;
  const [chats, setChats] = useState<Chat[]>(sourceChats);
  const [openId, setOpenId] = useState(sourceChats[0].id);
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
                <ProjectIcon project={open.project} />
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
            onReady={onAppsGalleryReady}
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
          session={artifactSession}
          board={board}
          onPick={(next) => onSurface("artifact", next)}
          onClose={closeArtifact}
          labels={demo.copy}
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
