// bottega: Apply the product feature policy at this entry point.
import { requireVisibleFeature } from "~/bottega/featureVisibility";
import { createFileRoute } from "@tanstack/react-router";
import { DiffsSettingsPanel } from "../components/settings/SettingsPanels";

export const Route = createFileRoute("/_chat/settings/diffs")({
  beforeLoad: requireVisibleFeature("diff", "/settings/general"),
  component: DiffsSettingsPanel,
});
