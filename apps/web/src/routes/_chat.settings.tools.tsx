// bottega: Apply the product feature policy at this entry point.
import { requireVisibleFeature } from "~/bottega/featureVisibility";
import { createFileRoute } from "@tanstack/react-router";
import { ToolsSettingsPanel } from "../components/settings/ToolsSettingsPanel";

export const Route = createFileRoute("/_chat/settings/tools")({
  beforeLoad: requireVisibleFeature("mcp-gateway", "/settings/general"),
  component: ToolsSettingsPanel,
});
