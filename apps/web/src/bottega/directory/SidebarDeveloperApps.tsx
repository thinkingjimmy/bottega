/**
 * [INPUT]: Shared developer App pin preferences and list links.
 * [OUTPUT]: Pinned Pull Requests and Issues links with App actions.
 * [POS]: Developer shortcuts in the sidebar's Apps list.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Link } from "@tanstack/react-router";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT } from "gt-react";
import { IssueGlyph } from "~/components/issue/issuePresentation";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { SidebarMenuItem } from "~/components/ui/sidebar";
import { AppActionsMenu, AppSidebarMenuItem, SidebarAppRow } from "../apps/appNavigation";
import {
  DEVELOPER_APP_ENTRIES,
  developerAppLinks,
  useDirectorySidebarEntry,
  type DevEntry,
} from "./directorySettings";

function SidebarDeveloperApp({
  entry,
  path,
  dismiss,
}: {
  entry: DevEntry;
  path: string;
  dismiss: () => void;
}) {
  const [added, setAdded] = useDirectorySidebarEntry(entry);
  const gt = useGT();
  if (!added || isHidden(entry)) return null;

  const pullRequests = entry === "pull-requests";
  const label = pullRequests
    ? gt`Pull requests`
    : gt({ context: "sidebar link to the list of issues" })`Issues`;
  const Icon = pullRequests ? PullRequestGlyph.pullRequest : IssueGlyph.issue;
  const link = developerAppLinks[entry];

  return (
    <SidebarMenuItem>
      <SidebarAppRow
        actions={
          <AppActionsMenu name={label} align="start">
            <AppSidebarMenuItem added={added} toggle={() => setAdded(false)} />
          </AppActionsMenu>
        }
        isActive={path === link.to}
        onClick={dismiss}
        render={<Link {...link} activeOptions={{ exact: true, includeSearch: false }} />}
      >
        <Icon />
        <span>{label}</span>
      </SidebarAppRow>
    </SidebarMenuItem>
  );
}

export function SidebarDeveloperApps({ path, dismiss }: { path: string; dismiss: () => void }) {
  return DEVELOPER_APP_ENTRIES.map((entry) => (
    <SidebarDeveloperApp key={entry} entry={entry} path={path} dismiss={dismiss} />
  ));
}
