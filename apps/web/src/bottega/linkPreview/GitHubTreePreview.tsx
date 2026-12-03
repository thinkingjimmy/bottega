/**
 * [INPUT]: GitHub tree URLs, Markdown URL decoding, and source control icons.
 * [OUTPUT]: The GitHubTree model, parseGitHubTreeUrl, and GitHubTreePreview.
 * [POS]: Supplies the repository and ref rows in a chat link's hover card.
 * [PROTOCOL]: Update this header when making changes.
 */

import { safeDecodeURIComponent } from "@t3tools/shared/markdownLinks";
import { GitBranchIcon } from "lucide-react";

import { getSourceControlPresentationForKind } from "~/sourceControlPresentation";

export interface GitHubTree {
  readonly owner: string;
  readonly repository: string;
  readonly refPath: string;
}

export function parseGitHubTreeUrl(url: URL): GitHubTree | null {
  if (url.host !== "github.com" && url.host !== "www.github.com") return null;
  const [, owner, repository, route, ...path] = url.pathname.split("/");
  if (route !== "tree" || !owner || !repository || !path[0]) return null;
  // A slash can belong to the ref or to a directory below it. Keep the full suffix.
  return {
    owner: safeDecodeURIComponent(owner),
    repository: safeDecodeURIComponent(repository),
    refPath: safeDecodeURIComponent(path.join("/").replace(/\/+$/u, "")),
  };
}

export function GitHubTreePreview({ owner, repository, refPath }: GitHubTree) {
  const { Icon, providerName } = getSourceControlPresentationForKind("github");
  return (
    <div
      dir="ltr"
      className="grid max-w-[min(--spacing(80),calc(var(--available-width)-0.875rem))] grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 px-1.5 py-1"
    >
      <Icon className="size-4" />
      <div className="flex min-w-0 items-baseline gap-1 text-sm leading-5">
        <span className="sr-only">{providerName} </span>
        <span className="truncate text-muted-foreground">{owner}</span>
        <span className="shrink-0 text-muted-foreground/60">/</span>
        <span className="truncate font-semibold">{repository}</span>
      </div>
      <GitBranchIcon aria-hidden className="size-3.5 justify-self-center text-muted-foreground" />
      <span className="truncate font-mono text-xs leading-4 text-muted-foreground">{refPath}</span>
    </div>
  );
}
