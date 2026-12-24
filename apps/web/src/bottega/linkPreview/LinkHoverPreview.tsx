/**
 * [INPUT]: Signed workspace assets, the connected environment API, GitHub tree links, and shared tooltips.
 * [OUTPUT]: Image and website hover content for Markdown links.
 * [POS]: Renders lightweight previews in the web and desktop chat clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { resolveMediaSource } from "@t3tools/client-runtime/media-source";
import { executeConnectedEnvironmentHttpRequest } from "@t3tools/client-runtime/state/environmentHttpAuth";
import { createEnvironmentQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { AssetResource } from "@t3tools/contracts/assets";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { WebsitePreviewImage, WebsitePreviewResult } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isPublicFaviconHost } from "@t3tools/shared/hostClassification";
import { mediaKindFromPath } from "@t3tools/shared/mediaPreview";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react";
import { GlobeIcon } from "lucide-react";
import { use, useState, type ReactElement } from "react";

import { useAssetUrlState } from "~/assets/assetUrls";
import { WorkspaceMutationIdContext } from "~/components/chat/ChatMarkdownMedia";
import { AttachmentImage } from "~/components/media/AttachmentImage";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { connectionAtomRuntime } from "~/connection/runtime";
import { cn } from "~/lib/utils";
import { useEnvironmentScope } from "~/state/session";
import { GitHubTreePreview, parseGitHubTreeUrl, type GitHubTree } from "./GitHubTreePreview";

const websitePreview = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:link-preview",
  staleTimeMs: 30_000,
  idleTtlMs: 30_000,
  execute: (input: { readonly url: string }) =>
    executeConnectedEnvironmentHttpRequest({
      group: "linkPreview",
      method: "POST",
      url: (urls) => urls.read(),
      request: ({ client, headers }) => client.read({ payload: input, headers }),
      timeoutMs: 6_000,
    }),
});
const emptyPreview = Atom.make(AsyncResult.success<WebsitePreviewResult>(null));

export function fileImageHoverSource(
  path: string,
  threadRef: ScopedThreadRef | undefined,
  cwd: string | undefined,
): { mimeType: string; resource: AssetResource | null } | null {
  const media = resolveMediaSource(path, {
    resolvedFilePath: path,
    threadId: threadRef?.threadId,
    workspaceRoot: cwd,
  });
  if (media?.kind !== "image") return null;
  return {
    mimeType: media.mimeType,
    resource:
      media.access === "environment"
        ? media.resource
        : cwd
          ? {
              _tag: "draft-workspace-file",
              cwd,
              path,
            }
          : null,
  };
}

function ImageUnavailable() {
  const gt = useGT();
  return <span className="block px-1 text-muted-foreground">{gt`Image unavailable`}</span>;
}

function ImagePlaceholder() {
  return <div aria-hidden className="size-33 max-w-full rounded-md bg-muted" />;
}

function ImagePreview({ src, name, mimeType }: { src: string; name: string; mimeType: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <ImageUnavailable />;
  return (
    <AttachmentImage
      src={src}
      name={name}
      alt={name}
      mimeType={mimeType}
      decoding="async"
      draggable={false}
      className="block h-auto max-h-33 w-auto max-w-[min(--spacing(60),calc(var(--available-width)-0.875rem))] rounded-md object-contain"
      onError={() => setFailed(true)}
    />
  );
}

export function FileImageHoverPreview({
  environmentId,
  resource,
  mimeType,
  name,
}: {
  environmentId: EnvironmentId | null;
  resource: AssetResource | null;
  mimeType: string;
  name: string;
}) {
  const revision = use(WorkspaceMutationIdContext);
  const asset = useAssetUrlState(environmentId, resource, revision);
  if (resource === null || environmentId === null || asset._tag === "Failure") {
    return <ImageUnavailable />;
  }
  if (asset._tag === "Loading") return <ImagePlaceholder />;
  return <ImagePreview key={asset.url} src={asset.url} name={name} mimeType={mimeType} />;
}

function imageDataUrl(image: WebsitePreviewImage) {
  return `data:${image.mimeType};base64,${image.base64}`;
}

function WebsiteCover({ image }: { image: WebsitePreviewImage }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={imageDataUrl(image)}
      alt=""
      decoding="async"
      draggable={false}
      className="h-[74px] w-[102px] max-w-[30%] shrink-0 rounded-md bg-muted object-cover"
      onError={() => setFailed(true)}
    />
  );
}

function WebsitePreview({
  url,
  environmentId,
  imageLink,
  gitHubTree,
}: {
  url: URL;
  environmentId: EnvironmentId | null;
  imageLink: boolean;
  gitHubTree: GitHubTree | null;
}) {
  const mayRead = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const publicLink =
    !url.port &&
    !url.username &&
    !url.password &&
    url.href.length <= 4096 &&
    isPublicFaviconHost(url.hostname);
  const result = useAtomValue(
    environmentId && mayRead && publicLink
      ? websitePreview({ environmentId, input: { url: url.href } })
      : emptyPreview,
  );
  const preview = AsyncResult.getOrElse(result, () => null);
  if (preview?.kind === "image") {
    return (
      <ImagePreview
        src={imageDataUrl(preview.image)}
        name={url.hostname}
        mimeType={preview.image.mimeType}
      />
    );
  }
  if (!preview && gitHubTree) return <GitHubTreePreview {...gitHubTree} />;
  if (imageLink && !preview) {
    return AsyncResult.isInitial(result) ? <ImagePlaceholder /> : <ImageUnavailable />;
  }
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-3 p-1",
        preview && "w-95 max-w-[min(--spacing(95),calc(var(--available-width)-0.875rem))]",
      )}
    >
      {preview?.image && <WebsiteCover image={preview.image} />}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5 text-2xs leading-4 text-muted-foreground">
          <GlobeIcon aria-hidden className="size-3 shrink-0" />
          <span className="truncate" dir="ltr">
            {url.host}
          </span>
        </div>
        {preview?.title && (
          <div dir="auto" className="truncate text-sm font-semibold leading-5">
            {preview.title}
          </div>
        )}
        {preview?.description && (
          <p dir="auto" className="line-clamp-2 leading-4.5 text-muted-foreground">
            {preview.description}
          </p>
        )}
      </div>
    </div>
  );
}

export function WebsiteHoverLink({
  href,
  environmentId,
  link,
}: {
  href: string;
  environmentId: EnvironmentId | null;
  link: ReactElement;
}) {
  const url = new URL(href.startsWith("//") ? `https:${href}` : href);
  const gitHubTree = parseGitHubTreeUrl(url);
  const kind = gitHubTree ? null : mediaKindFromPath(href);
  if (kind === "audio" || kind === "video")
    return <SharedTooltipTrigger render={link} label={href} />;
  url.hash = "";
  return (
    <SharedTooltipTrigger
      render={link}
      variant="preview"
      label={
        <WebsitePreview
          key={url.href}
          url={url}
          environmentId={environmentId}
          imageLink={kind === "image"}
          gitHubTree={gitHubTree}
        />
      }
    />
  );
}
