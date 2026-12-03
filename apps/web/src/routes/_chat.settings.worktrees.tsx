// bottega: Apply the product feature policy at this entry point.
import { requireVisibleFeature } from "~/bottega/featureVisibility";
import { createFileRoute } from "@tanstack/react-router";
import { WorktreesSettingsPanel } from "../components/settings/WorktreesSettings";

export const Route = createFileRoute("/_chat/settings/worktrees")({
  beforeLoad: requireVisibleFeature("worktrees", "/settings/general"),
  component: WorktreesSettingsPanel,
});
