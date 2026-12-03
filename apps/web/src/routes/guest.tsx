// bottega: Apply the product feature policy at this entry point.
import { requireVisibleFeature } from "~/bottega/featureVisibility";
import { createFileRoute } from "@tanstack/react-router";

import { GuestPage } from "../components/guest/GuestPage";

export const Route = createFileRoute("/guest")({
  beforeLoad: requireVisibleFeature("guest-links"),
  component: GuestPage,
});
