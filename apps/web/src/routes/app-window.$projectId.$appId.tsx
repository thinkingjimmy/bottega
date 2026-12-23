/**
 * [INPUT]: The route's App reference and its paired environment.
 * [OUTPUT]: The /app-window/:projectId/:appId route.
 * [POS]: Mounts an App in an independent window without the workspace shell.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute, redirect } from "@tanstack/react-router";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { AppWindowPage } from "../bottega/apps/AppPage";
import { appWindowEnvironment } from "../bottega/apps/routes/appWindowPath";

export const Route = createFileRoute("/app-window/$projectId/$appId")({
  beforeLoad: ({ context }) => {
    const url = new URL(window.location.href);
    if (appWindowEnvironment(url) === undefined && context.authGateState.status !== "authenticated")
      throw redirect({ to: "/pair", replace: true });
  },
  component: () => {
    const { projectId, appId } = Route.useParams();
    const url = new URL(window.location.href);
    const environmentId = appWindowEnvironment(url);
    const route = url.searchParams.get("route");
    return (
      <AppWindowPage
        app={{ projectId: ProjectId.make(projectId), appId }}
        environmentId={environmentId ?? (url.searchParams.has("environmentId") ? null : undefined)}
        route={route && route.length <= 2_000 ? route : undefined}
      />
    );
  },
});
