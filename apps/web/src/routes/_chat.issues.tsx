// bottega: Apply the product feature policy at this entry point.
import { requireVisibleFeature } from "~/bottega/featureVisibility";
import { createFileRoute } from "@tanstack/react-router";

import { IssuesPage } from "../components/issue/IssuesPage";
import { issuesSearchFromUrl } from "../components/issue/issuesSearch.logic";

export const Route = createFileRoute("/_chat/issues")({
  beforeLoad: requireVisibleFeature("issues"),
  validateSearch: issuesSearchFromUrl,
  component: IssuesPage,
});
