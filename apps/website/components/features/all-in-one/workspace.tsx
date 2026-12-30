/**
 * [INPUT]: The homepage sidebar and composer, localized labels, and a project-specific example for each editor.
 * [OUTPUT]: Shared Bottega window, artifact panes, sample Agent actions, and keyboard controls.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import type { SiteCatalog } from "@/lib/i18n";
import { AgentLogo, BottegaWordmark, D, Stroke } from "../../icons";
import { ProductSidebar } from "../../window/product-window";
import { ProductComposerFrame } from "../../window/product-composer";

export type TourCopy = SiteCatalog["features"]["allInOneArticle"];
type Labels = {
  copy: TourCopy;
  chrome: SiteCatalog["demo"]["chrome"];
  footer: SiteCatalog["demo"]["sidebarFooter"];
};
export const Guide = createContext<Labels | null>(null);
export function useGuide() {
  const guide = use(Guide);
  if (!guide) throw new Error("Missing Atlas guide");
  return guide;
}
export const stops = ["plan", "design", "develop", "analyze", "launch"] as const;
const ages = ["2m", "18m", "3h", "1d", "2d"];
export const tools = [
  "docs",
  "board",
  "design",
  "styles",
  "changes",
  "simulator",
  "sheets",
  "data",
  "motion",
] as const;
export type Tool = (typeof tools)[number];
const paths: Record<Tool, string> = {
  docs: "M14 2H6a3 3 0 0 0-3 3v14a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V9Zm0 0v5a2 2 0 0 0 2 2h5",
  board:
    "M10 14a8 8 0 1 1 6-6M12 10h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z",
  design:
    "M12 2a10 10 0 1 0 0 20c3 0 3-2.5 2-4s-.5-3 2-3h2A4 4 0 0 0 22 11C22 6 17 2 12 2Zm-6 9h.5M9 7h.5m4.5 0h.5M17 10h.5",
  styles: D.grid,
  changes:
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M9 12h6m-3-3v6m-3 3h6",
  simulator: D.smartphone,
  sheets: D.table,
  data: D.chartColumn,
  motion: "M22 12a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM4 7h2M1 12h4m-1 5h2",
};
export function ToolIcon({ tool, size = 15 }: { tool: Tool; size?: number }) {
  return (
    <span className="at-tool" data-tool={tool}>
      <Stroke d={paths[tool]} size={size} width={1.7} />
    </span>
  );
}
export function Logo({ size = 15 }: { size?: number }) {
  return <Image width={size} height={size} src="/weekend-atlas-icon.svg" alt="" unoptimized />;
}
const screens = ["explore", "trail", "saved"];
export function Screen({ index, hero = false }: { index: number; hero?: boolean }) {
  const { copy } = useGuide();
  return (
    <Image
      alt={copy.ui.screens[index]}
      src={"/app-screens/" + screens[index] + ".webp"}
      width={390}
      height={844}
      loading={hero ? "eager" : "lazy"}
      draggable={false}
    />
  );
}
export function Sidebar({ current }: { current: number }) {
  const { chrome, footer, copy } = useGuide();
  return (
    <aside className="win-sidebar">
      <div className="traffic" aria-hidden="true">
        <i />
        <i />
        <i />
        <span className="icon-slot">
          <Stroke d={D.panelLeft} size={15} />
        </span>
      </div>
      <ProductSidebar chrome={chrome} footerCopy={footer} interactiveFooter>
        {copy.ui.threads.map((thread, i) => (
          <a
            href={"#" + stops[i]}
            key={thread}
            className="thread-card"
            aria-current={current === i ? "step" : undefined}
          >
            <Logo />
            <span className="title">{thread}</span>
            <span className="thread-time">{ages[i]}</span>
          </a>
        ))}
      </ProductSidebar>
    </aside>
  );
}
export function Composer({ example, onClick }: { example?: string; onClick: () => void }) {
  const { chrome } = useGuide();
  return (
    <button
      type="button"
      className="at-compose"
      aria-label={example || chrome.askAnything}
      onClick={onClick}
      data-draft={!!example}
    >
      <ProductComposerFrame placeholder={chrome.askAnything} draft={example}>
        <AgentLogo backend="codex" />
        <Stroke d={D.shieldCheck} size={15} />
      </ProductComposerFrame>
    </button>
  );
}
export function Tabs({
  items,
  short,
  icons,
  active,
  choose,
  label,
  variant = "line",
}: {
  items: readonly string[];
  short?: readonly string[];
  icons: readonly string[];
  active: number;
  choose: (v: number) => void;
  label: string;
  variant?: "line" | "capsule";
}) {
  return (
    <div
      className={variant === "capsule" ? "at-tabs at-tabs--capsule" : "at-tabs"}
      data-markdown-ignore="true"
      role="group"
      aria-label={label}
    >
      {items.map((title, i) => (
        <button
          type="button"
          key={title}
          aria-pressed={i === active}
          onClick={() => choose(i)}
          onKeyDown={(e) => {
            const to = (
              { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: items.length - 1 } as Record<
                string,
                number
              >
            )[e.key];
            if (to === undefined) return;
            e.preventDefault();
            const next = (to + items.length) % items.length;
            choose(next);
            e.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
          }}
        >
          <Stroke d={icons[i]} size={15} width={1.7} />
          {short ? (
            <>
              <span>{title}</span>
              <span>{short[i]}</span>
            </>
          ) : (
            title
          )}
        </button>
      ))}
    </div>
  );
}
export function FileLink({
  tool,
  children,
  onClick,
}: {
  tool: Tool;
  children: ReactNode;
  onClick?: () => void;
}) {
  const workspace = use(WorkspaceContext);
  return (
    <button className="at-file" type="button" onClick={onClick ?? (() => workspace?.expand(tool))}>
      <ToolIcon tool={tool} />
      {children}
      <Stroke d={D.arrowUpRight} size={15} />
    </button>
  );
}
export function Prompt({ children }: { children: ReactNode }) {
  return <p className="at-prompt">{children}</p>;
}

type Example = { tab?: number; prompt: string; reply: string; apply: () => void };
const WorkspaceContext = createContext<{
  ask: (ex: Example) => void;
  expanded: string;
  expand: (key: string) => void;
} | null>(null);

export function Workspace({
  step,
  title,
  chat,
  example,
  children,
  tab = 0,
}: {
  step: number;
  title: string;
  chat: ReactNode;
  example: Example;
  children: ReactNode;
  tab?: number;
}) {
  const { copy } = useGuide();
  const [chatOpen, showChat] = useState<boolean>();
  const [expanded, expand] = useState("");
  const [lastTab, setLastTab] = useState(tab);
  const [draft, showDraft] = useState<Example | "main">();
  const [sent, setSent] = useState<Example>();
  if (tab !== lastTab) {
    setLastTab(tab);
    expand("");
    showDraft(undefined);
    showChat(undefined);
  }
  const activeDraft = draft === "main" ? example : draft;
  const log = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const ask = (ex: Example | "main") => {
    expand("");
    showChat(true);
    showDraft(ex);
    requestAnimationFrame(() => chatRef.current?.scrollIntoView({ block: "nearest" }));
  };
  function send() {
    if (!activeDraft) return ask("main");
    activeDraft.apply();
    setSent(activeDraft);
    showDraft(undefined);
    requestAnimationFrame(() => log.current?.scrollTo({ top: log.current.scrollHeight }));
  }
  return (
    <WorkspaceContext value={{ ask, expanded, expand }}>
      <div
        className="window at-window"
        data-step={stops[step]}
        data-panel={activeDraft?.tab ?? tab}
        data-chat={chatOpen}
        data-expanded={expanded || undefined}
        data-markdown-ignore="true"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            expand("");
            showDraft(undefined);
            showChat(undefined);
          }
        }}
      >
        {step !== 3 && <Sidebar current={step} />}
        <div className="at-body">
          <div className="at-window-title">
            <a href={"#" + stops[step]} className="at-brand">
              <BottegaWordmark />
              <Stroke d={D.chevronDown} size={11} />
            </a>
            <button
              type="button"
              onClick={() => {
                expand("");
                showChat(!chatRef.current?.offsetWidth);
              }}
              title={copy.ui.toggleChat}
              className="at-thread"
            >
              <Stroke d={D.message} size={14} />
              {title}
            </button>
            <button
              type="button"
              onClick={() => ask("main")}
              className="at-add"
              title={copy.ui.tryExample}
            >
              <Stroke d={D.plus} size={14} />
              <span>{copy.ui.add}</span>
            </button>
          </div>
          <div className="at-panels">
            <div className="at-pane at-chat" ref={chatRef}>
              <div className="at-bar">
                <Logo />
                {step === 3 ? title : copy.ui.threads[step]}
                <button
                  type="button"
                  className="at-last"
                  aria-label={copy.ui.hideChat}
                  onClick={() => {
                    showChat(false);
                    showDraft(undefined);
                  }}
                >
                  <Stroke d={D.arrowUp} size={15} />
                </button>
              </div>
              <div ref={log} className="at-log">
                {chat}
                {sent && (
                  <div aria-live="polite">
                    <Prompt>{sent.prompt}</Prompt>
                    <p>{sent.reply}</p>
                  </div>
                )}
              </div>
              {activeDraft && (
                <div className="at-example">
                  {copy.ui.example}{" "}
                  <button
                    aria-label={copy.ui.cancelExample}
                    type="button"
                    onClick={() => showDraft(undefined)}
                  >
                    <Stroke d={D.x} size={16} />
                  </button>
                </div>
              )}
              <Composer onClick={send} example={activeDraft?.prompt} />
            </div>
            {children}
          </div>
        </div>
      </div>
    </WorkspaceContext>
  );
}

export function Pane({
  tool,
  title,
  example,
  controls,
  children,
}: {
  tool: Tool;
  title: string;
  example?: Example;
  controls?: ReactNode;
  children: ReactNode;
}) {
  const { copy } = useGuide();
  const bench = use(WorkspaceContext)!;
  const expanded = bench.expanded === tool;
  return (
    <div className="at-pane" data-editor={tool} data-full={expanded}>
      <div className="at-bar">
        <span className="at-extra">
          <Stroke d={D.grip} size={14} />
        </span>
        <ToolIcon tool={tool} />
        <strong>{title}</strong>
        {example && (
          <>
            <span className="at-extra">
              <Stroke d={D.chevronDown} size={10} />
            </span>
            <span className="at-last at-extra">
              <Stroke d={D.history} size={14} />
              <Stroke d={D.messageCircle} size={14} />
            </span>
            <button type="button" className="at-ask" onClick={() => bench.ask(example)}>
              <Stroke d={D.message} size={15} />
              {copy.ui.ask}
            </button>
          </>
        )}
        {controls}
        <button
          className="at-expand"
          type="button"
          aria-label={(expanded ? copy.ui.collapse : copy.ui.expand).replace("{name}", title)}
          onClick={() => bench.expand(expanded ? "" : tool)}
        >
          <Stroke d={expanded ? D.minimize : D.maximize} size={14} />
        </button>
      </div>
      {children}
    </div>
  );
}
