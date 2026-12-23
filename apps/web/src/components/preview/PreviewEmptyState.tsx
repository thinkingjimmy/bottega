/**
 * [INPUT]: Preview history, local server discovery, and URL actions.
 * [OUTPUT]: PreviewEmptyState, the browser's centered start view.
 * [POS]: Fills the browser viewport before a page opens.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T } from "gt-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { parseUrl } from "@t3tools/shared/url";
import { Globe, History, RadioTower } from "lucide-react";

import { BrowserStatusLayout } from "~/bottega/panel/BrowserStatusLayout";
import type { BrowserHistoryEntry } from "~/browserHistoryStore";
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from "~/components/ui/empty";
import { DiscoveryList } from "../ui/discovery-list";

import { PreviewLocalServerCard } from "./PreviewLocalServerCard";
import { PreviewRecentUrlCard } from "./PreviewRecentUrlCard";
import { useDiscoveredLocalServers } from "./useDiscoveredLocalServers";

interface Props {
  threadRef: ScopedThreadRef;
  environmentId: EnvironmentId;
  configuredUrls?: ReadonlyArray<string> | undefined;
  recentEntries: ReadonlyArray<BrowserHistoryEntry>;
  onRemoveRecent: (url: string) => void;
  onOpenUrl: (url: string) => void;
}

export function PreviewEmptyState({
  threadRef,
  environmentId,
  configuredUrls,
  recentEntries,
  onRemoveRecent,
  onOpenUrl,
}: Props) {
  const servers = useDiscoveredLocalServers({
    environmentId,
    configuredUrls,
  });
  const recents: BrowserHistoryEntry[] = [];
  for (const entry of recentEntries) {
    if (parseUrl(entry.url) !== null) recents.push(entry);
    if (recents.length === 8) break;
  }

  if (servers.length === 0 && recents.length === 0) {
    return (
      // bottega: Center the prompt in the browser viewport.
      <BrowserStatusLayout>
        <Empty>
          <EmptyMedia variant="icon">
            <Globe className="size-4.5 text-muted-foreground" />
          </EmptyMedia>
          <EmptyTitle>
            <T>No preview yet</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>
              Type a URL above, or run a dev script. Local servers this thread starts will show up
              here automatically.
            </T>
          </EmptyDescription>
        </Empty>
      </BrowserStatusLayout>
    );
  }

  return (
    // bottega: Center discovery lists as a group and let long lists scroll.
    <BrowserStatusLayout className="gap-6 px-5 py-8">
      {recents.length > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <History className="size-4 shrink-0" />
            <h2 className="font-medium">
              <T>Recently used</T>
            </h2>
          </div>
          <DiscoveryList>
            {recents.map((entry) => (
              <PreviewRecentUrlCard
                key={entry.url}
                threadRef={threadRef}
                entry={entry}
                onOpen={() => onOpenUrl(entry.url)}
                onRemove={() => onRemoveRecent(entry.url)}
              />
            ))}
          </DiscoveryList>
        </div>
      ) : null}
      {servers.length > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <RadioTower className="size-4 shrink-0" />
            <h2 className="font-medium">
              <T>Local servers</T>
            </h2>
          </div>
          <DiscoveryList>
            {servers.map((server) => (
              <PreviewLocalServerCard
                key={`${server.host}:${server.port}`}
                threadRef={threadRef}
                server={server}
                onOpen={() => onOpenUrl(server.requestedUrl)}
              />
            ))}
          </DiscoveryList>
          <p className="px-1 text-xs text-muted-foreground">
            <T>Select a live local server to open it in this browser tab.</T>
          </p>
        </div>
      ) : null}
    </BrowserStatusLayout>
  );
}
