/**
 * [INPUT]: App identifiers and surface shapes for panel browser tests.
 * [OUTPUT]: Fixture builders for App detail data, App surfaces, and the appRpc mock modules.
 * [POS]: Shared fixtures for the bottega/apps browser tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { AppDetail } from "@t3tools/contracts/bottega";
import type { RightPanelSurface } from "../../rightPanelStore";

export function appDetailFixture(app: { projectId?: string; appId: string }): AppDetail {
  const projectId = app.projectId ?? "project-1";
  return {
    projectId: ProjectId.make(projectId),
    appId: app.appId,
    projectName: "Demo",
    name: app.appId,
    description: "",
    icon: "notebook-pen",
    pinned: false,
    builtIn: false,
    manifest: {
      version: 1,
      id: app.appId,
      name: app.appId,
      description: "",
      entry: "index.html",
      tables: [],
      sdk: "1",
    },
    version: 1,
    snapshotId: "snapshot-1",
    accessExpiresAt: 0,
    entryUrl: `/api/apps/${projectId}/${app.appId}/~grant/index.html`,
    fileUrlPrefix: `/api/app-files/${projectId}/~grant/`,
    runtimeVersion: "1",
  } as AppDetail;
}

export function appSurface(appId: string, projectId = "project-1"): RightPanelSurface {
  return {
    id: `app:${projectId}:${appId}`,
    kind: "app",
    projectId: ProjectId.make(projectId),
    appId,
    name: appId,
  } as RightPanelSurface;
}
