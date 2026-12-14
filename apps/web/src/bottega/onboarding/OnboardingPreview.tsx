/**
 * [INPUT]: WelcomePage's checked projects and ready agents, ProviderInstanceIcon, formatRelativeTime, the wordmark mask.
 * [OUTPUT]: OnboardingPreview — an inert Bottega window drawn like the current shell, with abstract conversation bars.
 * [POS]: apps/web/src/bottega/onboarding's right half inside OnboardingScene, clear of the 440px setup column; it shows only the user's real choices.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ProviderDriverKind } from "@t3tools/contracts";
import {
  ArrowUpIcon,
  CheckIcon,
  FolderIcon,
  FolderPlusIcon,
  LayoutGridIcon,
  ListFilterIcon,
  MicIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
} from "lucide-react";
import { useGT, useMessages } from "gt-react";
import type { CSSProperties } from "react";

import { ProviderInstanceIcon } from "../../components/chat/ProviderInstanceIcon";
import { cn } from "../../lib/utils";
import { formatRelativeTime } from "../../timestampFormat";
import type { OnboardingStep } from "./onboardingSteps.logic";
import wordmarkUrl from "../sidebar/wordmark.png";

export interface OnboardingPreviewProject {
  readonly key: string;
  readonly name: string;
  readonly lastActiveAt: string | null;
}

export interface OnboardingPreviewAgent {
  readonly key: string;
  readonly driver: ProviderDriverKind;
  readonly name: string;
}

// Title widths for the abstract thread rows, so the list reads as text without inventing titles.
const TITLE_WIDTHS = [78, 62, 70, 54, 66, 74, 58];
const BADGE_HUES = [262, 200, 330, 150, 28, 290, 180, 50];
const TRAFFIC_LIGHTS = ["#ff5f57", "#febc2e", "#28c840"];

function ProjectBadge({ name }: { readonly name: string }) {
  const words = name.split(/[-_\s/]+/).filter(Boolean);
  const initials = (
    words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? "").slice(0, 2)
  ).toUpperCase();
  const hue = BADGE_HUES[[...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 8];
  return (
    <span
      className="grid size-4 shrink-0 place-items-center rounded-xs text-5xs font-bold"
      style={{
        background: `color-mix(in oklab, hsl(${hue} 60% 55%) 24%, var(--card))`,
        color: `color-mix(in oklab, hsl(${hue} 60% 50%) 75%, var(--foreground))`,
      }}
    >
      {initials}
    </span>
  );
}

function Bar({
  className,
  style,
}: {
  readonly className?: string;
  readonly style?: CSSProperties;
}) {
  return (
    <span className={cn("block h-2 rounded-full bg-foreground/10", className)} style={style} />
  );
}

export function OnboardingPreview({
  step,
  projects,
  agents,
  showUsageBadge = false,
}: {
  readonly step: OnboardingStep;
  readonly projects: ReadonlyArray<OnboardingPreviewProject>;
  readonly agents: ReadonlyArray<OnboardingPreviewAgent>;
  readonly showUsageBadge?: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const age = (lastActiveAt: string | null) => {
    const relative =
      lastActiveAt === null ? null : formatRelativeTime(lastActiveAt, undefined, messages);
    if (relative === null) return "";
    return relative.suffix === null ? gt({ context: "relative time" })`now` : relative.value;
  };
  const current = agents[0];
  const first = projects[0];

  return (
    <div data-step={step} className="group/preview absolute inset-0">
      {/* Runs off the right and bottom edges; the projects step is a camera move onto the sidebar. */}
      <div
        style={{ transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)" }}
        className="absolute top-26 left-140 flex h-168 w-182 origin-top-left overflow-hidden rounded-xl bg-sidebar text-xs text-foreground shadow-2xl ring-1 ring-foreground/10 motion-safe:transition-transform motion-safe:duration-900 group-data-[step=projects]/preview:translate-x-4 group-data-[step=projects]/preview:scale-130"
      >
        <aside className="flex w-60 shrink-0 flex-col px-2">
          <div className="flex h-10 items-center gap-4 px-1.5 text-muted-foreground">
            <span className="flex gap-1.75">
              {TRAFFIC_LIGHTS.map((color) => (
                <i key={color} className="size-2.75 rounded-full" style={{ background: color }} />
              ))}
            </span>
            <PanelLeftIcon className="size-3.5" />
          </div>
          <div className="mb-2 flex h-12 items-center justify-between px-1.5">
            <span
              className="block h-[26px] w-[70px] -translate-y-[1.5px] bg-current"
              style={{ mask: `url("${wordmarkUrl}") left center / contain no-repeat` }}
            />
            <span className="flex gap-2.5 text-muted-foreground">
              <ListFilterIcon className="size-3.5" />
              <FolderPlusIcon className="size-3.5" />
              <SearchIcon className="size-3.5" />
            </span>
          </div>
          <div className="flex h-7.5 items-center gap-2 px-1.5 text-xs">
            <SquarePenIcon className="size-3.5 text-muted-foreground" />
            {gt`New thread`}
          </div>
          <div className="flex h-7.5 items-center gap-2 px-1.5 text-xs">
            <LayoutGridIcon className="size-3.5 text-muted-foreground" />
            {gt`Apps`}
          </div>
          <div className="mt-2.5 flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden">
            {projects.length === 0 ? (
              <p className="py-4 text-center text-muted-foreground">{gt`No projects yet`}</p>
            ) : null}
            {projects.map((project, index) => (
              <div
                key={project.key}
                className={cn(
                  "shrink-0 rounded-lg px-2 py-1.5 motion-safe:transition-opacity motion-safe:duration-300 motion-safe:starting:opacity-0",
                  index === 0 && "bg-card",
                )}
              >
                <div className="flex h-4.5 items-center gap-1.5 text-2xs text-muted-foreground">
                  <ProjectBadge name={project.name} />
                  <span className="min-w-0 flex-1 truncate">{project.name}</span>
                  <span className="tabular-nums">{age(project.lastActiveAt)}</span>
                </div>
                <Bar
                  className="mt-2 mb-1 h-2.5 bg-foreground/14"
                  style={{ width: `${TITLE_WIDTHS[index % TITLE_WIDTHS.length]}%` }}
                />
              </div>
            ))}
          </div>
          <div className="flex h-10 items-center justify-between gap-2 px-1.5 text-muted-foreground">
            <SettingsIcon className="size-3.5 shrink-0" />
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2 py-0.5 text-2xs font-medium text-foreground motion-safe:transition-[opacity,translate] motion-safe:duration-200",
                showUsageBadge ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
              )}
            >
              <span aria-hidden className="size-2 rounded-full bg-success" />
              {gt`Usage limits`}
            </span>
          </div>
        </aside>

        <div className="my-1 me-1 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/80 bg-background">
          <div className="flex h-7.5 shrink-0 items-center gap-1.5 px-3 text-xs">
            {first ? (
              <>
                <ProjectBadge name={first.name} />
                <span className="text-muted-foreground">{first.name}</span>
                <span className="text-muted-foreground">/</span>
              </>
            ) : null}
            <Bar className="w-40 bg-foreground/14" />
            <PanelRightIcon className="ms-auto size-3.5 text-muted-foreground" />
          </div>
          <div className="flex min-h-0 max-w-130 flex-1 flex-col justify-end gap-3 px-6 pt-5 pb-3">
            <span className="ms-auto block h-11 w-3/5 rounded-xl bg-foreground/8" />
            <Bar className="w-1/3" />
            <div className="flex flex-col gap-2 py-1">
              <Bar />
              <Bar className="w-11/12" />
              <Bar className="w-2/3" />
            </div>
            <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
              <Bar className="w-1/2" />
              <Bar className="w-2/5" />
            </div>
          </div>
          <div className="relative mx-4 mb-2 max-w-122 shrink-0 rounded-2xl border border-border bg-card">
            {/* The composer's agent menu, open while the agents step is up. */}
            <div className="absolute right-10 bottom-11.5 w-55 rounded-xl border border-border bg-popover p-1.5 opacity-0 shadow-lg motion-safe:translate-y-2 motion-safe:transition-[opacity,translate] motion-safe:duration-500 group-data-[step=agents]/preview:translate-y-0 group-data-[step=agents]/preview:opacity-100 group-data-[step=agents]/preview:delay-500">
              {agents.map((agent, index) => (
                <div
                  key={agent.key}
                  className={cn(
                    "flex h-8 items-center gap-2 rounded-md px-2 text-xs",
                    index === 0 && "bg-accent",
                  )}
                >
                  <ProviderInstanceIcon
                    driverKind={agent.driver}
                    displayName={agent.name}
                    iconClassName="size-3.5"
                  />
                  <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                  <span className="text-2xs text-success-foreground">
                    {gt({ context: "agent status" })`Ready`}
                  </span>
                  {index === 0 ? <CheckIcon className="size-3" /> : null}
                </div>
              ))}
              {agents.length > 0 ? <div className="mx-0.5 my-1 h-px bg-border" /> : null}
              <div className="flex h-8 items-center gap-2 px-2 text-xs text-muted-foreground">
                <PlusIcon className="size-3.5" />
                {gt`Add more agents`}
              </div>
            </div>
            <p className="px-3.5 pt-3 pb-1.5 text-xs text-muted-foreground">
              {gt`Ask anything. @ files, threads & skills, / commands`}
            </p>
            <div className="flex items-center gap-1 px-2 pb-2 text-muted-foreground">
              <PlusIcon className="mx-1.5 size-3.5" />
              {current ? (
                <span className="ms-auto flex h-7.5 items-center gap-1.5 rounded-lg px-2 text-xs text-foreground group-data-[step=agents]/preview:bg-foreground/10">
                  <ProviderInstanceIcon
                    driverKind={current.driver}
                    displayName={current.name}
                    iconClassName="size-3.5"
                  />
                  {current.name}
                </span>
              ) : (
                <span className="ms-auto" />
              )}
              <MicIcon className="mx-1.5 size-3.5" />
              <span className="grid size-7 place-items-center rounded-full bg-foreground/14 text-foreground">
                <ArrowUpIcon className="size-3.5" />
              </span>
            </div>
          </div>
          <div className="flex max-w-130 items-center gap-1.5 px-5.5 pb-3 text-2xs text-muted-foreground">
            <FolderIcon className="size-3" />
            {gt`Current checkout`}
          </div>
        </div>
      </div>
    </div>
  );
}
