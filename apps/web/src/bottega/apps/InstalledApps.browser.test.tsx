/**
 * [INPUT]: InstalledAppInstallPage, InstalledAppPage, and InstalledAppsSection with injectable test backends.
 * [OUTPUT]: Browser tests for project switching, GitHub links, install consent, update direction, the non-desktop Space view, and uninstall.
 * [POS]: Browser test coverage for Stage 3 installable App UI and cross-client sandbox boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { RegistryContext, RegistryProvider } from "@effect/atom-react";
import { ProjectId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerConfig } from "@t3tools/contracts/server";
import type {
  AppDataId,
  InstalledAppDetail,
  InstalledAppId,
  InstalledAppPackageId,
  InstalledAppPreviewResult,
  InstalledAppSha256,
  InstalledAppSnapshotId,
  InstalledAppVersion,
  InstalledProjectSummary,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { toastManager } from "~/components/ui/toast";
import { environmentCatalog } from "~/connection/catalog";
import { environmentProjects } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { act, render } from "../../../test/render";
import {
  InstalledAppInstallPage,
  type InstalledAppInstallBackend,
} from "./InstalledAppInstallPage";
import { installedAppsChangeProject } from "./appRpc";
import { InstalledAppPage, type InstalledAppPageBackend } from "./InstalledAppPage";
import { InstalledProjectManager } from "./InstalledProjectManager";
import { InstalledProjectPage } from "./InstalledProjectPage";
import { InstalledAppsSection } from "./InstalledAppsSection";

const ENV_ID = "env-local" as EnvironmentId;
const INST_ID = "inst_xreader001" as InstalledAppId;
const SNAP_ID = "snap_1_0_0_abcdef123456" as InstalledAppSnapshotId;
const DATA_ID = "appdata_xreader001" as AppDataId;
const SHA_V1 = "a".repeat(64) as InstalledAppSha256;
const SHA_V2 = "b".repeat(64) as InstalledAppSha256;

const SAMPLE_PREVIEW: InstalledAppPreviewResult = {
  packageId: "x-reader" as InstalledAppPackageId,
  displayName: "X",
  description: "Browse X with searchable local reading history.",
  icon: "brand-x",
  publisher: "Bottega Official (thinkingjimmy)",
  repo: "thinkingjimmy/bottega-x",
  repoUrl: "https://github.com/thinkingjimmy/bottega-x",
  version: "1.0.0" as InstalledAppVersion,
  releaseTag: "v1.0.0",
  releaseUrl: "https://github.com/thinkingjimmy/bottega-x/releases/tag/v1.0.0",
  releaseNotes: "Initial X reading history release.",
  assetName: "x-reader-v1.0.0.zip",
  assetSize: 42_000,
  sha256: SHA_V1,
  minClientVersion: "0.1.0",
  clientCompatible: true,
  browserOrigin: "https://x.com",
  observePaths: ["/home"],
  datasetLabel: "X Reading History",
  existingDataCandidates: [
    {
      dataId: DATA_ID,
      name: "X Reading History",
      description: "Saved history",
      timeZone: "America/New_York",
      updatedAt: "2026-12-27T01:00:00.000Z",
    },
  ],
};

const SAMPLE_DETAIL: InstalledAppDetail = {
  installationId: INST_ID,
  packageId: "x-reader" as InstalledAppPackageId,
  name: "X",
  description: "Browse X with searchable local reading history.",
  icon: SAMPLE_PREVIEW.icon,
  publisher: "Bottega Official (thinkingjimmy)",
  repo: "thinkingjimmy/bottega-x",
  version: "1.0.0" as InstalledAppVersion,
  releaseTag: "v1.0.0",
  snapshotId: SNAP_ID,
  sha256: SHA_V1,
  dataId: DATA_ID,
  pinned: false,
  browserOrigin: "https://x.com",
  installedAt: "2026-12-27T01:00:00.000Z",
  updatedAt: "2026-12-27T01:00:00.000Z",
  manifest: {
    version: 1,
    id: "x-reader",
    name: "X",
    description: "Browse X with searchable local reading history.",
    icon: "globe",
    entry: "index.html",
    tables: ["x_history"],
    sdk: "1",
    browser: {
      origin: "https://x.com",
      startPath: "/home",
      detailPaths: ["/{handle}/status/{digits}"],
      panelTitle: "Recently viewed",
      observe: {
        paths: ["/home"],
        scope: "main",
        items: ['article[data-testid="tweet"]'],
        allowedLinks: ["/{handle}/status/{digits}"],
      },
    },
  },
  entryUrl: `/api/installed-apps/${INST_ID}/${SNAP_ID}/~grant.sig/index.html`,
  fileUrlPrefix: `/api/installed-apps/${INST_ID}/${SNAP_ID}/~grant.sig/`,
  accessExpiresAt: Date.parse("2026-12-27T02:00:00.000Z"),
  observeFingerprint: "fp-v1",
  snapshots: [
    {
      snapshotId: SNAP_ID,
      version: "1.0.0" as InstalledAppVersion,
      releaseTag: "v1.0.0",
      sha256: SHA_V1,
      schemaVersion: 1,
      observeFingerprint: "fp-v1",
      releaseNotes: "Initial release",
      installedAt: "2026-12-27T01:00:00.000Z",
      active: true,
    },
  ],
};

const OLDER_RELEASE: InstalledAppPreviewResult = {
  ...SAMPLE_PREVIEW,
  version: "0.9.0" as InstalledAppVersion,
  releaseTag: "v0.9.0",
  assetName: "x-reader-v0.9.0.zip",
  alreadyInstalled: {
    installationId: INST_ID,
    snapshotId: SNAP_ID,
    version: SAMPLE_DETAIL.version,
    dataId: DATA_ID,
    isSameVersion: false,
    isDowngrade: true,
    observeScopeChanged: true,
  },
};

const PROJECT_APP: InstalledProjectSummary = {
  kind: "project",
  name: "Notes",
  packageId: "notebook",
  canManage: true,
  installationId: INST_ID,
  snapshotId: SNAP_ID,
  sha256: SHA_V1,
  version: SAMPLE_DETAIL.version,
  supportedClients: ["desktop"],
  snapshots: [],
  bindings: [],
};

const FIRST_BINDING: InstalledProjectSummary["bindings"][number] = {
  bindingId: "binding-1",
  activationId: "active-1",
  projectId: ProjectId.make("project-1"),
  projectName: "First project",
  canRead: true,
  canWrite: false,
  pendingRead: [],
  pendingWrite: [],
};

function withEmptyCatalog(children: React.ReactNode) {
  const catalog = { isReady: true, entries: new Map() };
  return (
    <RegistryProvider initialValues={[[environmentCatalog.catalogValueAtom, catalog]]}>
      {children}
    </RegistryProvider>
  );
}

it.each([false, true])(
  "selects projects on the installed version (older link: %s)",
  async (older) => {
    const requests: string[] = [];
    const backend: InstalledAppInstallBackend = {
      previewInstall: async () => {
        const { datasetLabel: _, ...release } = SAMPLE_PREVIEW;
        return {
          ...release,
          kind: "project",
          packageId: "notebook",
          displayName: "Notes",
          browserOrigin: null,
          observePaths: [],
          ...(older
            ? {
                projectInstall: {
                  installationId: INST_ID,
                  snapshotId: SNAP_ID,
                  version: "2.0.0" as InstalledAppVersion,
                  sha256: SHA_V2,
                  isDowngrade: true,
                },
              }
            : {}),
        };
      },
      install: async () => {
        throw new Error("unexpected dataset install");
      },
      installProject: async (input) => {
        requests.push(input.expectedSha256, input.version);
        return { ...PROJECT_APP, version: input.version, sha256: input.expectedSha256 };
      },
      onOpenInstalled: () => {},
      onCancel: () => {},
    };
    await using screen = await render(
      withEmptyCatalog(
        <InstalledAppInstallPage
          packageId="notebook"
          environmentId={ENV_ID}
          backend={backend}
          isDesktop
        />,
      ),
      { router: "/apps/install/notebook" },
    );
    await expect.element(screen.getByText("Desktop only")).toBeVisible();
    await expect.element(screen.getByText("Isolated data")).not.toBeInTheDocument();
    expect(requests).toEqual([]);
    await userEvent.click(
      screen.getByRole("button", { name: older ? "Manage projects" : "Install", exact: true }),
    );
    await expect.element(page.getByRole("dialog", { name: "Choose a project" })).toBeVisible();
    expect(requests).toEqual(older ? [SHA_V2, "2.0.0"] : [SHA_V1, SAMPLE_PREVIEW.version]);
    await userEvent.click(page.getByRole("button", { name: "Close" }));
    await expect.element(screen.getByRole("button", { name: "Choose a project" })).toBeVisible();
  },
);

it.each(["cancel", "view", "allow"] as const)(
  "filters eligible projects and handles the user’s access decision after keyboard selection (%s)",
  async (decision) => {
    const project = (id: string, title: string) => ({
      id: ProjectId.make(id),
      title,
      environmentId: ENV_ID,
      workspaceRoot: "/work/" + id,
      defaultModelSelection: null,
      scripts: [],
      createdAt: SAMPLE_DETAIL.installedAt,
      updatedAt: SAMPLE_DETAIL.updatedAt,
      archivedAt: null,
    });
    const notes = project("notes", "Course notes");
    const config = serverEnvironment.configValueAtom(ENV_ID);
    const registry = AtomRegistry.make({
      initialValues: [
        Atom.initialValue(config, null, { skipInitialRun: true }),
        Atom.initialValue(
          environmentCatalog.catalogValueAtom,
          { isReady: true, entries: new Map() },
          { skipInitialRun: true },
        ),
        Atom.initialValue(
          environmentProjects.projectsAtom,
          [
            project("scratch", "Temporary"),
            { ...project("flagged", "Scratch"), isScratch: true as const },
            { ...project("archive", "Archived"), archivedAt: SAMPLE_DETAIL.updatedAt },
            { ...project("other", "Remote"), environmentId: "other-host" as EnvironmentId },
            project("real", "No project"),
            project("slides", "Course slides"),
            notes,
          ],
          { skipInitialRun: true },
        ),
      ],
    });
    registry.mount(environmentProjects.projectsAtom);
    registry.mount(config);
    registry.mount(environmentCatalog.catalogValueAtom);
    using change = vi.spyOn(installedAppsChangeProject, "run");
    change
      .mockReturnValueOnce(
        Effect.succeed({
          installationId: INST_ID,
          pending: {
            ticket: "request-1",
            projectId: notes.id,
            projectName: notes.title,
            read: [{ directory: ".", effect: "include" }],
            write: [{ directory: "lessons", effect: "include" }],
            writeLimits: [
              {
                directory: "lessons",
                operation: "writeText",
                direct: false,
                extensions: [".mdx"],
                maxBytes: 1048576,
              },
            ],
            currentRead: [],
            currentWrite: [],
          },
        }),
      )
      .mockReturnValueOnce(Effect.succeed({ installationId: INST_ID }));
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <InstalledProjectManager environmentId={ENV_ID} app={PROJECT_APP} />
      </RegistryContext.Provider>,
    );
    const choose = screen.getByRole("button", { name: "Choose a project" });
    await userEvent.click(choose);
    const dialog = page.getByRole("dialog");
    const search = dialog.getByRole("combobox");
    await expect.element(search).toHaveFocus();
    expect(dialog.getByRole("option").elements()).toHaveLength(0);
    const loadConfig = (scratchWorkspaceRoot: string) =>
      act(() => {
        registry.ensureNode(config).setInitialValue({ scratchWorkspaceRoot } as ServerConfig);
      });
    await loadConfig("/work/scratch");
    expect(
      dialog
        .getByRole("option")
        .elements()
        .map((option) => option.textContent),
    ).toEqual(["No project", "Course slides", "Course notes"]);
    await userEvent.fill(search, "none here");
    await expect.element(dialog.getByText("No matching projects.")).toBeVisible();
    await userEvent.fill(search, "COURSE");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect.element(dialog.getByText("lessons/", { exact: true })).toBeVisible();
    await expect.element(dialog.getByText("Read the entire project")).toBeVisible();
    await expect.element(dialog.getByText(".mdx")).toBeVisible();
    expect(change.mock.calls.map((call) => call[1])).toEqual([
      {
        environmentId: ENV_ID,
        input: {
          action: "prepare",
          installationId: INST_ID,
          snapshotId: SNAP_ID,
          projectId: notes.id,
        },
      },
    ]);
    if (decision === "cancel") {
      await loadConfig(notes.workspaceRoot);
      await expect
        .element(dialog.getByRole("button", { name: "Allow read and write" }))
        .not.toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
    } else
      await userEvent.click(
        dialog.getByRole("button", {
          name: decision === "view" ? "Allow viewing only" : "Allow read and write",
        }),
      );
    await expect.element(dialog).not.toBeInTheDocument();
    expect(change.mock.calls[1]?.[1]).toEqual({
      environmentId: ENV_ID,
      input: {
        ...(decision === "cancel" ? { action: "cancel" } : { action: "confirm", decision }),
        installationId: INST_ID,
        snapshotId: SNAP_ID,
        ticket: "request-1",
      },
    });
    await expect.element(choose).toHaveFocus();
  },
);

it.each([true, false])(
  "filters linked projects and leaves read recovery available only to managers (canManage: %s)",
  async (canManage) => {
    await using screen = await render(
      withEmptyCatalog(
        <InstalledProjectManager
          environmentId={ENV_ID}
          app={{
            ...PROJECT_APP,
            canManage,
            bindings: [
              FIRST_BINDING,
              {
                ...FIRST_BINDING,
                bindingId: "binding-2",
                projectId: ProjectId.make("second"),
                projectName: "Second project",
                canRead: false,
              },
            ],
          }}
        />,
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Choose a project" }));
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("First project")).toBeVisible();
    const search = dialog.getByRole("searchbox");
    await userEvent.fill(search, "SECOND");
    await expect.element(dialog.getByText("First project")).not.toBeInTheDocument();
    await expect.element(dialog.getByText("Second project")).toBeVisible();
    expect(dialog.getByRole("link", { name: "Open" }).elements()).toHaveLength(canManage ? 1 : 0);
    await userEvent.fill(search, "First");
    await expect.element(dialog.getByRole("link", { name: "Open" })).toBeVisible();
  },
);

it("opens only an approved binding and keeps the other project behind its review", async () => {
  await using _screen = await render(
    withEmptyCatalog(
      <InstalledProjectManager
        onClose={() => {}}
        currentBindingId="binding-1"
        environmentId={ENV_ID}
        app={{
          ...PROJECT_APP,
          bindings: [
            FIRST_BINDING,
            {
              ...FIRST_BINDING,
              bindingId: "binding-2",
              projectId: ProjectId.make("project-2"),
              projectName: "Second project",
              pendingWrite: [{ directory: "notes", effect: "include" }],
            },
          ],
        }}
      />,
    ),
    { router: "/app-window/project-1/notes" },
  );
  await expect.element(page.getByText("View only").first()).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Review access" })).toBeVisible();
  const link = page.getByRole("link", { name: "Open", exact: true });
  await expect.element(link).toBeVisible();
  const target = new URL(link.element().getAttribute("href")!, window.location.origin);
  expect(target.pathname).toBe("/apps/installed/" + INST_ID);
  expect(target.searchParams.get("environmentId")).toBe(ENV_ID);
  expect(target.searchParams.get("bindingId")).toBe("binding-1");
  expect(target.searchParams.has("projectId")).toBe(false);
  await expect.element(page.getByRole("button", { name: "Uninstall" })).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Unlink" }).first())
    .not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: "Link another project" }));
  await expect.element(page.getByRole("combobox")).toBeVisible();
  expect(page.getByRole("button", { name: "Add project" }).elements()).toHaveLength(0);
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await expect.element(link).toBeVisible();

  using change = vi.spyOn(installedAppsChangeProject, "run");
  change
    .mockReturnValueOnce(
      Effect.succeed({
        installationId: INST_ID,
        pending: {
          ticket: "upgrade-1",
          projectId: ProjectId.make("project-2"),
          projectName: "Second project",
          currentRead: [{ directory: ".", effect: "include" }],
          currentWrite: [],
          read: [],
          write: [{ directory: "notes", effect: "include" }],
        },
      }),
    )
    .mockReturnValueOnce(Effect.succeed({ installationId: INST_ID }));
  await userEvent.click(page.getByRole("button", { name: "Review access" }));
  await expect.element(page.getByText("Current access")).toBeVisible();
  await expect.element(page.getByText("Additional access")).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Allow viewing only" }))
    .not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: "Keep current access" }));
  await expect.element(link).toBeVisible();
  expect(change.mock.calls[1]?.[1].input).toEqual({
    action: "confirm",
    decision: "decline",
    ticket: "upgrade-1",
    installationId: INST_ID,
    snapshotId: SNAP_ID,
  });
});

it("does not mount installed project code from a desktop history link on Web", async () => {
  await using screen = await render(
    withEmptyCatalog(
      <InstalledProjectPage
        environmentId={ENV_ID}
        installationId={INST_ID}
        bindingId="binding-1"
      />,
    ),
  );
  await expect.element(screen.getByText("Desktop only")).toBeVisible();
  expect(document.querySelector("iframe")).toBeNull();
});
it("installs only after confirmation and opens the installed App for an older link", async () => {
  const installedCalls: Array<{ expectedSha256: string; dataId?: string }> = [];
  const opened: string[] = [];
  const backend: InstalledAppInstallBackend = {
    previewInstall: async ({ version }) =>
      version === OLDER_RELEASE.version ? OLDER_RELEASE : SAMPLE_PREVIEW,
    install: async (input) => {
      installedCalls.push({
        expectedSha256: input.expectedSha256,
        ...(input.dataId ? { dataId: input.dataId } : {}),
      });
      return SAMPLE_DETAIL;
    },
    onOpenInstalled: (installationId) => {
      opened.push(installationId);
    },
    onCancel: () => {},
  };

  const confirmation = (version?: InstalledAppVersion) =>
    withEmptyCatalog(
      <InstalledAppInstallPage
        packageId={SAMPLE_PREVIEW.packageId}
        version={version}
        environmentId={ENV_ID}
        backend={backend}
        isDesktop
      />,
    );
  await using screen = await render(confirmation(), { router: "/apps/install/x-reader" });

  await expect.element(screen.getByText("thinkingjimmy/bottega-x")).toBeVisible();
  await expect.element(screen.getByText("Bottega Official (thinkingjimmy)")).toBeVisible();
  await expect.element(screen.getByText(SHA_V1)).toBeVisible();
  await screen.container
    .querySelector<HTMLImageElement>("[data-install-confirmation] img")!
    .decode();
  expect(installedCalls).toHaveLength(0);

  await userEvent.click(screen.getByRole("button", { name: "Install and open" }));
  await vi.waitFor(() => expect(opened).toEqual([INST_ID]));
  expect(installedCalls).toEqual([{ expectedSha256: SHA_V1, dataId: DATA_ID }]);

  await screen.rerender(confirmation(OLDER_RELEASE.version));
  await userEvent.click(screen.getByRole("button", { name: "Open", exact: true }));
  expect(opened).toEqual([INST_ID, INST_ID]);
  expect(installedCalls).toHaveLength(1);
});

it("updates while preserving existing dataset, binds expected snapshot, requires renewed consent, and handles deleted dataset replacement (F13, F15, F23)", async () => {
  const updateCalls: Array<Parameters<InstalledAppInstallBackend["install"]>[0]> = [];
  const opened: string[] = [];
  const updatePreview: InstalledAppPreviewResult = {
    ...SAMPLE_PREVIEW,
    version: "1.1.0" as InstalledAppVersion,
    releaseTag: "v1.1.0",
    sha256: SHA_V2,
    releaseNotes: "Updated card markers for new X layout.",
    alreadyInstalled: {
      installationId: INST_ID,
      version: "1.0.0" as InstalledAppVersion,
      snapshotId: SNAP_ID,
      isSameVersion: false,
      isDowngrade: false,
      observeScopeChanged: true,
      dataId: DATA_ID,
    },
    existingDataCandidates: [],
  };

  const backend: InstalledAppInstallBackend = {
    previewInstall: async () => updatePreview,
    install: async (input) => {
      updateCalls.push(input);
      return { ...SAMPLE_DETAIL, version: "1.1.0" as InstalledAppVersion };
    },
    onOpenInstalled: (installationId) => {
      opened.push(installationId);
    },
    onCancel: () => {},
  };

  await using screen = await render(
    withEmptyCatalog(
      <InstalledAppInstallPage
        packageId={"x-reader" as InstalledAppPackageId}
        environmentId={ENV_ID}
        backend={backend}
        isDesktop
      />,
    ),
    { router: "/apps/install/x-reader" },
  );

  await expect.element(screen.getByText(/will be kept across this update/i)).toBeVisible();
  await expect
    .element(screen.getByText(/changes the App's declared browser observation scope/i))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Update" }));
  await vi.waitFor(() => expect(opened).toHaveLength(1));
  expect(updateCalls).toEqual([
    {
      environmentId: ENV_ID,
      packageId: "x-reader",
      version: "1.1.0",
      expectedSha256: SHA_V2,
      expectedInstallationId: INST_ID,
      expectedSnapshotId: SNAP_ID,
      expectedDataId: DATA_ID,
    },
  ]);

  // F13: When the existing installation's dataset was deleted, confirmation offers explicit dataset replacement.
  const repairCalls: Array<Parameters<InstalledAppInstallBackend["install"]>[0]> = [];
  const repairBackend: InstalledAppInstallBackend = {
    previewInstall: async () => ({
      ...SAMPLE_PREVIEW,
      alreadyInstalled: {
        installationId: INST_ID,
        version: "1.0.0" as InstalledAppVersion,
        snapshotId: SNAP_ID,
        isSameVersion: true,
        isDowngrade: false,
        observeScopeChanged: false,
        dataId: DATA_ID,
        dataUnavailable: true,
      },
      existingDataCandidates: [],
    }),
    install: async (input) => {
      repairCalls.push(input);
      return SAMPLE_DETAIL;
    },
    onOpenInstalled: () => {},
    onCancel: () => {},
  };

  await using repairScreen = await render(
    withEmptyCatalog(
      <InstalledAppInstallPage
        packageId={"x-reader" as InstalledAppPackageId}
        environmentId={ENV_ID}
        backend={repairBackend}
        isDesktop
      />,
    ),
    { router: "/apps/install/x-reader" },
  );

  await expect.element(repairScreen.getByText(/previous dataset was deleted/i)).toBeVisible();
  await userEvent.click(repairScreen.getByRole("button", { name: "Reconnect dataset" }));
  await vi.waitFor(() => expect(repairCalls).toHaveLength(1));
  expect(repairCalls[0]).toMatchObject({
    expectedInstallationId: INST_ID,
    expectedSnapshotId: SNAP_ID,
    expectedDataId: DATA_ID,
    createNewData: true,
  });
});

it("shows Space on non-desktop clients and skips older releases when checking for updates", async () => {
  let uninstalled = false;
  const openUpdate = vi.fn();
  const backend: InstalledAppPageBackend = {
    detailAtom: Atom.make(AsyncResult.success(SAMPLE_DETAIL)),
    pin: async () => {},
    checkUpdate: async () => OLDER_RELEASE,
    rollback: async () => {},
    uninstall: async () => {
      uninstalled = true;
      return { preservedDataId: DATA_ID };
    },
    renewAccess: async () => SAMPLE_DETAIL,
    onOpenUpdateConfirmation: openUpdate,
    onUninstalled: () => {},
  };

  await using screen = await render(
    withEmptyCatalog(
      <InstalledAppPage
        installationId={INST_ID}
        environmentId={ENV_ID}
        backend={backend}
        isDesktop={false}
      />,
    ),
    { router: `/apps/installed/${INST_ID}` },
  );

  await expect.element(screen.getByText(/built-in Space viewer/i)).toBeVisible();
  // D-40 hard check: zero external package iframes mounted on Web/Mobile.
  expect(document.querySelectorAll("iframe").length).toBe(0);

  using toast = vi.spyOn(toastManager, "add");
  await userEvent.click(screen.getByRole("button", { name: "App actions" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Check for updates" }));
  await vi.waitFor(() => expect(toast.mock.calls.at(-1)?.[0].type).toBe("info"));
  expect(openUpdate).not.toHaveBeenCalled();

  // Open actions menu and confirm uninstall dialog explains Space data is preserved.
  await userEvent.click(screen.getByRole("button", { name: "App actions" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Uninstall App" }));
  await expect
    .element(
      screen.getByText(
        /saved Space dataset, hidden table settings, and retention rules stay intact/i,
      ),
    )
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Uninstall" }));
  await vi.waitFor(() => expect(uninstalled).toBe(true));
});

it("uses local artwork in the Apps directory and never loads an external icon", async () => {
  const directory = (icon: string) =>
    withEmptyCatalog(
      <InstalledAppsSection
        appsOverride={[{ environmentId: ENV_ID, app: { ...SAMPLE_DETAIL, icon } }]}
      />,
    );
  await using screen = await render(directory(SAMPLE_DETAIL.icon), { router: "/apps" });
  const card = screen
    .getByRole("listitem")
    .filter({ has: screen.getByRole("link", { name: "Open X" }) });
  await expect.element(card).toBeVisible();
  const image = card.element().querySelector("img")!;
  const icon = image.parentElement!;
  await image.decode();
  expect(image.alt).toBe("");
  expect(
    new URL(image.src).protocol === "data:" || new URL(image.src).origin === location.origin,
  ).toBe(true);

  await screen.rerender(directory("https://example.com/icon.png"));
  expect(card.element().querySelector("img")).toBeNull();
  expect(icon.querySelector("svg")).not.toBeNull();
});

it("keeps the remote computer when opening an App or its available Space data without a primary", async () => {
  const directory = (dataUnavailable: boolean) =>
    withEmptyCatalog(
      <InstalledAppsSection
        appsOverride={[{ environmentId: ENV_ID, app: { ...SAMPLE_DETAIL, dataUnavailable } }]}
      />,
    );
  await using screen = await render(directory(true), { router: "/apps" });
  const open = screen.getByRole("link", { name: "Open X" });
  expect(open.element().getAttribute("href")).toContain("environmentId=" + ENV_ID);
  const menu = screen.getByRole("button", { name: "App options for X" });
  const data = page.getByRole("menuitem", { name: "Open data in Space" });
  await userEvent.click(menu);
  await expect.element(page.getByRole("menu")).toBeVisible();
  expect(data.elements()).toHaveLength(0);
  await userEvent.keyboard("{Escape}");
  await screen.rerender(directory(false));
  await userEvent.click(menu);
  await userEvent.click(data);
  await vi.waitFor(() =>
    expect(screen.router?.state.location.href).toBe(
      `/apps/space/data/${DATA_ID}?environmentId=${ENV_ID}`,
    ),
  );
});

it("rejects unsafe pasted links and accepts official install links in the Apps directory", async () => {
  await using screen = await render(withEmptyCatalog(<InstalledAppsSection appsOverride={[]} />), {
    router: "/apps",
  });

  await userEvent.click(screen.getByRole("button", { name: "Install from link" }));
  const input = screen.getByLabelText("Install link");
  await userEvent.fill(input, "bottega://apps/install/x-reader?auto=1");
  await userEvent.click(screen.getByRole("button", { name: "Review install" }));
  await expect.element(screen.getByRole("alert")).toBeVisible();
  await userEvent.fill(input, "https://github.com/thinkingjimmy/bottega-x");
  await userEvent.click(screen.getByRole("button", { name: "Review install" }));
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
});
