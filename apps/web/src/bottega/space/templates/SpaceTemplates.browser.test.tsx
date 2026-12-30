/**
 * [INPUT]: SpaceTemplatesPage, TemplateUseDialog, SpaceCreateMenu, and TemplateInstallRequestCard wired via zero-mock SpaceTemplatesTestContext.
 * [OUTPUT]: Zero-mock Chromium browser tests covering all 5 marketplace states, E3 multi-computer tabs, incompatible items, 3rd-column detail & hidden empty related section, blocked update dialog, F2-D deferred 0-byte upload & 4 recovery states, SpaceCreateMenu installed templates, and TemplateInstallRequestCard pending/collapsed states.
 * [POS]: Real-browser integration coverage for Open Artifact Templates Web/Desktop UI.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import {
  EnvironmentId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  type InstalledTemplateRecord,
  type MarketplaceTemplateEntry,
  type OpenArtifactTemplatesCatalogResult,
} from "@t3tools/contracts/bottega";
import { ChatAttachmentId } from "@t3tools/contracts/chatAttachment";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { TemplateInstallRequestItem } from "@t3tools/client-runtime/template-install-request";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { SidebarProvider } from "~/components/ui/sidebar";
import { ToastProvider } from "~/components/ui/toast";
import { SpaceCreateMenu } from "../SpaceCreateMenu";
import { SpaceTemplatesPage } from "./SpaceTemplatesPage";
import { TemplateInstallRequestCard } from "./TemplateInstallRequestCard";
import { TemplateUseDialog } from "./TemplateUseDialog";
import {
  SpaceTemplatesTestContext,
  useTemplateCatalogOverlayStore,
  type SpaceTemplatesTestSnapshot,
  type SpaceTemplatesTestWorld,
} from "./useSpaceTemplates";

const ENV_MACBOOK = EnvironmentId.make("env-macbook");
const ENV_MINI = EnvironmentId.make("env-mini");
const PROJ_MACBOOK = ProjectId.make("proj-podcast");
const PROJ_MINI = ProjectId.make("proj-mini");
const CODEX_ID = ProviderInstanceId.make("codex");

const TEST_PROVIDER: ServerProvider = {
  instanceId: CODEX_ID,
  driver: ProviderDriverKind.make("codex"),
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-26T10:00:00.000Z",
  models: [{ slug: "gpt-5.4", name: "GPT-5.4", isCustom: false, capabilities: null }],
  slashCommands: [],
  skills: [],
};

const PODCAST_ENTRY: MarketplaceTemplateEntry = {
  entryKey: "podcast-digest@open-artifacts",
  marketplace: "open-artifacts",
  slug: "podcast-digest",
  uid: "open-artifacts:podcast-digest",
  name: "Podcast Digest",
  title: "Podcast Digest & Transcript",
  summary: "Turn long podcasts into highlights and chaptered transcripts.",
  description: "Generates a structured digest and timestamped transcript.",
  version: "2.8.0",
  digest: "digest-280",
  base: "docs",
  category: "writing",
  tags: ["podcast"],
  needs: [],
  related: [],
  author: "Open Artifacts",
  license: "MIT",
  homepage: null,
  iconPath: "icon.svg",
  previewPaths: [],
  inputs: [],
  modes: [
    { id: "both", label: "Digest & Transcript" },
    { id: "transcript", label: "Structured Transcript" },
  ],
  fileCount: 4,
  totalBytes: 10_000,
  installed: true,
  installedVersion: "2.7.0",
  installedDigest: "digest-270",
  updateAvailable: true,
  compatibility: { status: "compatible" },
};

const EXPLAINER_ENTRY: MarketplaceTemplateEntry = {
  entryKey: "explainer-video@open-artifacts",
  marketplace: "open-artifacts",
  slug: "explainer-video",
  uid: "open-artifacts:explainer-video",
  name: "Explainer Video",
  title: "Explainer Video",
  summary: "Animated explainer videos from a prompt or article.",
  description: "Creates a motion explainer with captions.",
  version: "1.1.0",
  digest: "digest-110",
  base: "motion",
  category: "video",
  tags: ["motion"],
  needs: [],
  related: ["podcast-digest"],
  author: "Open Artifacts",
  license: "MIT",
  homepage: null,
  iconPath: null,
  previewPaths: [],
  inputs: [],
  modes: [],
  fileCount: 3,
  totalBytes: 8_000,
  installed: false,
  installedVersion: null,
  installedDigest: null,
  updateAvailable: false,
  compatibility: { status: "compatible" },
};

const XHS_ENTRY: MarketplaceTemplateEntry = {
  entryKey: "xhs-book-cards@open-artifacts",
  marketplace: "open-artifacts",
  slug: "xhs-book-cards",
  uid: "open-artifacts:xhs-book-cards",
  name: "XHS Book Cards",
  title: "XHS Book Cards",
  summary: "Book summary cards.",
  description: "Contains starter scripts.",
  version: "2.6.0",
  digest: "digest-260",
  base: "design",
  category: "design",
  tags: ["cards"],
  needs: [],
  related: [],
  author: "Open Artifacts",
  license: "MIT",
  homepage: null,
  iconPath: null,
  previewPaths: [],
  inputs: [],
  modes: [],
  fileCount: 11,
  totalBytes: 24_000,
  installed: false,
  installedVersion: null,
  installedDigest: null,
  updateAvailable: false,
  compatibility: {
    status: "incompatible",
    reasonCode: "starter_contains_script_or_external_resource",
    reasonMessage: "Starter artboards contain custom scripts and external Google Fonts links.",
  },
};

const PODCAST_INSTALLED: InstalledTemplateRecord = {
  id: "podcast-digest",
  uid: "open-artifacts:podcast-digest",
  version: "2.7.0",
  digest: "digest-270",
  sha256: "a".repeat(64),
  base: "docs",
  name: "Podcast Digest",
  title: "Podcast Digest & Transcript",
  summary: "Turn podcasts into highlights and transcripts.",
  description: "Official podcast template.",
  author: "Open Artifacts",
  category: "writing",
  tags: ["podcast"],
  related: [],
  inputs: [
    {
      id: "source",
      label: "Video URL or transcript",
      type: "source",
      required: true,
      placeholder: "Paste link or attach subtitle",
    },
    {
      id: "language",
      label: "Output language",
      type: "select",
      options: ["en", "zh"],
    },
    {
      id: "voice",
      label: "Voice",
      type: "select",
      options: ["captions", "narrator"],
      lockedValue: "captions",
      lockedReason: "No speech generator is configured on this computer.",
    },
  ],
  modes: [
    { id: "both", label: "Digest & Transcript" },
    { id: "transcript", label: "Structured Transcript" },
  ],
  voiceoverCapability: "none",
  cachedIconDataUrl: null,
  marketplace: { name: "open-artifacts", slug: "podcast-digest" },
  installedFrom: "podcast-digest@open-artifacts",
};

function makeCachedCatalog(
  overrides: Partial<OpenArtifactTemplatesCatalogResult> = {},
): OpenArtifactTemplatesCatalogResult {
  return {
    entries: [PODCAST_ENTRY, EXPLAINER_ENTRY, XHS_ENTRY],
    cachedAt: "2026-12-26T10:00:00.000Z",
    fetchError: null,
    sourceLabel: "Official Open Artifacts templates",
    repo: "openartifactsai/open-artifacts-templates",
    ...overrides,
  };
}

function createTestWorld(initial: Partial<SpaceTemplatesTestSnapshot> = {}): {
  readonly world: SpaceTemplatesTestWorld;
  readonly update: (patch: Partial<SpaceTemplatesTestSnapshot>) => void;
} {
  useTemplateCatalogOverlayStore.getState().resetForTests();
  const listeners = new Set<() => void>();
  let snapshot: SpaceTemplatesTestSnapshot = {
    primaryEnvironmentId: ENV_MACBOOK,
    environments: [
      {
        environmentId: ENV_MACBOOK,
        label: "MacBook Pro",
        machineKind: "laptop",
        writable: true,
        connected: true,
      },
      {
        environmentId: ENV_MINI,
        label: "Mac mini",
        machineKind: "desktop",
        writable: true,
        connected: true,
      },
    ],
    projects: [
      {
        environmentId: ENV_MACBOOK,
        id: PROJ_MACBOOK,
        title: "podcast-notes",
        workspaceRoot: "/work/podcast-notes",
        defaultModelSelection: { instanceId: CODEX_ID, model: "gpt-5.4" },
        isScratch: false,
      },
      {
        environmentId: ENV_MINI,
        id: PROJ_MINI,
        title: "studio-ops",
        workspaceRoot: "/work/studio-ops",
        defaultModelSelection: { instanceId: CODEX_ID, model: "gpt-5.4" },
        isScratch: false,
      },
    ],
    providersByEnvironmentId: new Map([
      [ENV_MACBOOK, [TEST_PROVIDER]],
      [ENV_MINI, [TEST_PROVIDER]],
    ]),
    catalogByEnvironmentId: new Map(),
    installedByEnvironmentId: new Map(),
    ...initial,
  };

  return {
    world: {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSnapshot: () => snapshot,
    },
    update: (patch) => {
      snapshot = { ...snapshot, ...patch };
      for (const listener of listeners) listener();
    },
  };
}

it("covers empty first-entry, explicit load, refreshing without clearing, offline cache, and error-empty states", async () => {
  await page.viewport(1440, 900);
  let resolveRefresh: ((value: OpenArtifactTemplatesCatalogResult) => void) | null = null;
  const cachedData = makeCachedCatalog();
  const fetchImage = vi.fn().mockResolvedValue({
    dataUrl: "data:image/svg+xml;base64,PHN2Zy8+",
  });
  let failNextInitial = false;
  const fetchCatalog = vi.fn(
    (args: {
      readonly environmentId: EnvironmentId;
      readonly input: { readonly fetchMode: "initial_if_empty" | "refresh" };
    }) => {
      if (args.input.fetchMode === "initial_if_empty") {
        if (failNextInitial) {
          return Promise.resolve({
            entries: [],
            cachedAt: null,
            fetchError: "DNS lookup failed",
            sourceLabel: "Official Open Artifacts templates",
            repo: "openartifactsai/open-artifacts-templates",
          });
        }
        return Promise.resolve(cachedData);
      }
      return new Promise<OpenArtifactTemplatesCatalogResult>((resolve) => {
        resolveRefresh = resolve;
      });
    },
  );

  const { world } = createTestWorld({
    environments: [
      {
        environmentId: ENV_MACBOOK,
        label: "MacBook Pro",
        machineKind: "laptop",
        writable: true,
        connected: true,
      },
    ],
    installedByEnvironmentId: new Map([[ENV_MACBOOK, [PODCAST_INSTALLED]]]),
    fetchCatalog,
    fetchImage,
  });

  await using screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceTemplatesPage />
        </SidebarProvider>
      </ToastProvider>
    </SpaceTemplatesTestContext>,
  );

  // State 1: empty_first_entry
  await expect.element(screen.getByText("Browse official templates from GitHub")).toBeVisible();
  // Single computer hides E3 tabs
  expect(document.querySelector("[data-templates-host-tabs]")).toBeNull();

  await screen.getByRole("button", { name: "Load official templates" }).click();

  // State 2: normal cached list with incompatible item reason & disabled Install button
  await expect.element(screen.getByText("Podcast Digest")).toBeVisible();
  await expect
    .element(
      screen.getByText("Starter artboards contain custom scripts and external Google Fonts links."),
    )
    .toBeVisible();
  const xhsCard = document.querySelector<HTMLElement>('[data-template-card="xhs-book-cards"]');
  const xhsInstallButton = xhsCard?.querySelector<HTMLButtonElement>("button:disabled");
  expect(xhsInstallButton?.textContent).toContain("Install");

  // Icon fetched via daemon RPC data URL, never direct GitHub
  expect(fetchImage).toHaveBeenCalledWith(
    expect.objectContaining({
      environmentId: ENV_MACBOOK,
      input: expect.objectContaining({ slug: "podcast-digest", path: "icon.svg" }),
    }),
  );

  // State 3: manual refreshing keeps existing cards visible without clearing
  await screen.getByRole("button", { name: "Refresh" }).click();
  await expect.element(screen.getByText("Refreshing…")).toBeVisible();
  await expect.element(screen.getByText("Podcast Digest")).toBeVisible();

  // Resolve refresh into State 4: offline_cached fallback banner
  resolveRefresh!({
    ...cachedData,
    fetchError: "Network unreachable",
  });
  await expect.element(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  expect(document.querySelector('[data-templates-state="offline_cached"]')).not.toBeNull();
  await expect.element(screen.getByText("Podcast Digest")).toBeVisible();

  // State 5: error_empty (no cache + fetchError after initial load fails)
  useTemplateCatalogOverlayStore.getState().resetForTests();
  failNextInitial = true;
  await screen.getByRole("button", { name: "Load official templates" }).click();
  await expect.element(screen.getByText("Could not load official templates")).toBeVisible();
  await expect.element(screen.getByText("DNS lookup failed")).toBeVisible();
});

it("renders E3 multi-computer tabs, 3rd-column detail without empty related section, and blocked update dialog", async () => {
  await page.viewport(1440, 900);
  const cached = makeCachedCatalog();
  const previewUpdate = vi.fn().mockResolvedValue({
    allowed: false,
    reasonCode: "starter_contains_script_or_external_resource",
    reasonMessage: "New version 2.8.1 adds an external font stylesheet.",
    upToDate: false,
    id: "podcast-digest",
    uid: PODCAST_INSTALLED.uid,
    name: "Podcast Digest",
    fromVersion: "2.7.0",
    toVersion: "2.8.1",
    fromDigest: "digest-270",
    toDigest: "digest-281",
    base: "docs",
    starterFiles: [],
    changes: null,
    warnings: [],
  });

  const { world } = createTestWorld({
    catalogByEnvironmentId: new Map([
      [ENV_MACBOOK, cached],
      [ENV_MINI, cached],
    ]),
    installedByEnvironmentId: new Map([
      [ENV_MACBOOK, [PODCAST_INSTALLED]],
      [ENV_MINI, []],
    ]),
    fetchImage: vi.fn().mockResolvedValue({ dataUrl: null }),
    previewUpdate,
  });

  await using screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceTemplatesPage />
        </SidebarProvider>
      </ToastProvider>
    </SpaceTemplatesTestContext>,
  );

  // E3 multi-computer tabs are shown when >1 host is connected
  expect(document.querySelector("[data-templates-host-tabs]")).not.toBeNull();
  await expect.element(screen.getByRole("button", { name: "All computers" })).toBeVisible();

  // Click podcast-digest to open 3rd-column detail
  await screen.getByText("Podcast Digest").click();
  await expect.element(page.getByRole("complementary", { name: "Podcast Digest" })).toBeVisible();
  // `related: []` must NOT render an empty Related templates section
  expect(document.querySelector("[data-template-related-section]")).toBeNull();

  // Trigger Update from MacBook Pro row inside 3rd-column detail -> shows blocked safety dialog without confirm button
  const macbookRow = document.querySelector<HTMLElement>(
    `[data-template-host-row="${ENV_MACBOOK}"]`,
  );
  const updateBtn = [...(macbookRow?.querySelectorAll("button") ?? [])].find((btn) =>
    btn.textContent?.includes("Update"),
  );
  expect(updateBtn).toBeDefined();
  await userEvent.click(updateBtn!);

  await expect.element(page.getByText("Update blocked by safety check")).toBeVisible();
  await expect
    .element(page.getByText("New version 2.8.1 adds an external font stylesheet."))
    .toBeVisible();
  expect(
    [...document.querySelectorAll("button")].some((btn) =>
      btn.textContent?.includes("Confirm update"),
    ),
  ).toBe(false);
  await page.getByRole("button", { name: "Close" }).first().click();

  // Switch 3rd-column detail to Explainer Video (which HAS related: ["podcast-digest"])
  await screen.getByText("Explainer Video").click();
  expect(document.querySelector("[data-template-related-section]")).not.toBeNull();
});

it("keeps files at 0-byte local hold before confirm and handles all 4 TemplateUseDialog recovery states", async () => {
  await page.viewport(1440, 900);
  const uploadFiles = vi.fn().mockResolvedValue([
    {
      inputKey: "source",
      id: ChatAttachmentId.make("att-uploaded-1"),
      type: "file",
      name: "episode104.srt",
      mimeType: "text/plain",
      sizeBytes: 18,
    },
  ]);
  const previewInstall = vi.fn().mockResolvedValue({
    allowed: true,
    sha256: "a".repeat(64),
    id: "podcast-digest",
    uid: PODCAST_INSTALLED.uid,
    name: PODCAST_INSTALLED.name,
    version: "2.8.0",
    digest: "digest-280",
    base: "docs",
    bases: ["docs"],
    source: "podcast-digest@open-artifacts",
    starterFiles: [],
    skillSummary: null,
    warnings: [],
  });
  const onNavigate = vi.fn();
  const onClose = vi.fn();

  let submitAttempt = 0;
  let capturedSubmissionId = "";
  const submit = vi.fn((args: { readonly input: { readonly submissionId: string } }) => {
    submitAttempt += 1;
    capturedSubmissionId = args.input.submissionId;
    if (submitAttempt === 1) {
      return Promise.reject({
        _tag: "OpenArtifactTemplateError",
        code: "template_digest_changed",
        message: "Template digest updated",
        currentVersion: "2.8.0",
        currentDigest: "digest-280",
      });
    }
    if (submitAttempt === 2) {
      return Promise.resolve({
        phase: "ended_without_artifact" as const,
        submissionId: capturedSubmissionId,
        threadId: ThreadId.make("thread-ended-1"),
        runId: RunId.make("run-ended-1"),
        reason: "Agent stopped before publishing.",
      });
    }
    return Promise.resolve({
      phase: "message_accepted" as const,
      submissionId: capturedSubmissionId,
      threadId: ThreadId.make("thread-live-1"),
      runId: RunId.make("run-live-1"),
      messageId: MessageId.make("msg-live-1"),
    });
  });
  const getSubmissionStatus = vi.fn((args: { readonly input: { readonly submissionId: string } }) =>
    Promise.resolve({
      phase: "artifact_created" as const,
      submissionId: args.input.submissionId,
      threadId: ThreadId.make("thread-live-1"),
      runId: RunId.make("run-live-1"),
      artifactId: OpenArtifactId.make("art_0123456789ab"),
    }),
  );

  const PODCAST_V280: InstalledTemplateRecord = {
    ...PODCAST_INSTALLED,
    version: "2.8.0",
    digest: "digest-280",
  };
  let refreshWorldRef: ((patch: Partial<SpaceTemplatesTestSnapshot>) => void) | null = null;
  const { world, update } = createTestWorld({
    installedByEnvironmentId: new Map([
      [ENV_MACBOOK, [PODCAST_INSTALLED]],
      [ENV_MINI, []],
    ]),
    previewInstall,
    refreshInstalled: (environmentId) => {
      if (environmentId === ENV_MACBOOK) {
        refreshWorldRef?.({
          installedByEnvironmentId: new Map([
            [ENV_MACBOOK, [PODCAST_V280]],
            [ENV_MINI, []],
          ]),
        });
      }
    },
    onNavigate,
    submit,
    getSubmissionStatus,
  });
  refreshWorldRef = update;

  await using _screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <ToastProvider>
        <TemplateUseDialog
          initialEnvironmentId={ENV_MACBOOK}
          initialProjectId={PROJ_MACBOOK}
          template={PODCAST_INSTALLED}
          onClose={onClose}
          uploadFiles={uploadFiles}
        />
      </ToastProvider>
    </SpaceTemplatesTestContext>,
  );

  // Minimal F2-D form: locked Auto-fallback field present, NO "Save local draft" button
  await expect.element(page.getByText("Auto-fallback")).toBeVisible();
  expect(
    [...document.querySelectorAll("button")].some((btn) =>
      btn.textContent?.toLowerCase().includes("draft"),
    ),
  ).toBe(false);

  // Attach a local .srt file and verify 0 bytes uploaded while editing & switching host
  const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
  expect(fileInput).not.toBeNull();
  const srtFile = new File(["1\n00:00:01 Hi"], "episode104.srt", { type: "text/plain" });
  await userEvent.upload(fileInput!, srtFile);
  await expect.element(page.getByText("episode104.srt")).toBeVisible();
  expect(uploadFiles).not.toHaveBeenCalled();

  // Recovery State 1 (F7): switch destination to Mac mini (not installed) -> Install opens inline without destroying draft
  await page.getByRole("combobox", { name: "Target computer and project" }).click();
  await page.getByRole("option", { name: "studio-ops" }).click();
  expect(uploadFiles).not.toHaveBeenCalled();

  await page.getByRole("button", { name: "Next: Review" }).click();
  expect(document.querySelector('[data-template-recovery="not_installed"]')).not.toBeNull();
  await page.getByRole("button", { name: "Install on Mac mini" }).click();
  expect(previewInstall).toHaveBeenCalledWith({
    environmentId: ENV_MINI,
    input: { entryKey: "podcast-digest@open-artifacts" },
  });
  expect(onClose).not.toHaveBeenCalled();
  // Cancel inline install dialog -> returns to review with local file still intact
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.element(page.getByText("episode104.srt")).toBeVisible();

  // Switch back to MacBook Pro to verify States 2, 3, and 4 + upload only on Confirm
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("combobox", { name: "Target computer and project" }).click();
  await page.getByRole("option", { name: "podcast-notes" }).click();
  await page.getByRole("button", { name: "Next: Review" }).click();
  expect(uploadFiles).not.toHaveBeenCalled();

  // Recovery State 2 (F6): template_digest_changed refreshes full InstalledTemplateRecord before confirming
  await page.getByRole("button", { name: "Confirm & create" }).click();
  expect(uploadFiles).toHaveBeenCalledTimes(1);
  expect(uploadFiles).toHaveBeenCalledWith(expect.objectContaining({ environmentId: ENV_MACBOOK }));
  await expect.element(page.getByText("Template updated on this computer")).toBeVisible();
  await expect.element(page.getByText("v2.8.0")).toBeVisible();

  // Recovery State 4: ended_without_artifact preserves local file & allows Retry with saved inputs
  await page.getByRole("button", { name: "Confirm & create" }).click();
  await expect.element(page.getByText("Run ended without creating an artifact")).toBeVisible();
  await page.getByRole("button", { name: "Retry with saved inputs" }).click();
  await expect.element(page.getByText("episode104.srt")).toBeVisible();

  // Recovery State 3: message_accepted -> Check status with same submissionId -> auto-navigates on artifact_created
  await page.getByRole("button", { name: "Next: Review" }).click();
  await page.getByRole("button", { name: "Confirm & create" }).click();
  await expect
    .element(page.getByText("Message accepted. Waiting for artifact creation…"))
    .toBeVisible();
  const idBeforeCheck = capturedSubmissionId;

  await page.getByRole("button", { name: "Check status" }).click();
  expect(getSubmissionStatus).toHaveBeenCalledWith({
    environmentId: ENV_MACBOOK,
    input: { submissionId: idBeforeCheck },
  });
  expect(onNavigate).toHaveBeenCalledWith(
    expect.objectContaining({
      to: "/apps/space/artifact/$artifactId",
      params: { artifactId: "art_0123456789ab" },
    }),
  );
});

it("keeps bound destination on disconnect without falling back to another computer and avoids unbounded status poll loops", async () => {
  await page.viewport(1440, 900);
  const uploadFiles = vi.fn().mockResolvedValue([
    {
      inputKey: "source",
      id: ChatAttachmentId.make("att-macbook-1"),
      type: "file",
      name: "episode104.srt",
      mimeType: "text/plain",
      sizeBytes: 18,
    },
  ]);
  const submit = vi.fn().mockRejectedValue(new Error("WebSocket disconnected"));
  const getSubmissionStatus = vi.fn().mockResolvedValue({
    phase: "not_found" as const,
    submissionId: "any",
  });

  const { world, update } = createTestWorld({
    installedByEnvironmentId: new Map([
      [ENV_MACBOOK, [PODCAST_INSTALLED]],
      [ENV_MINI, [PODCAST_INSTALLED]],
    ]),
    latestChangeEventIdByEnvironmentId: new Map([[ENV_MACBOOK, "evt-existing-1"]]),
    submit,
    getSubmissionStatus,
  });

  await using _screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <ToastProvider>
        <TemplateUseDialog
          initialEnvironmentId={ENV_MACBOOK}
          initialProjectId={PROJ_MACBOOK}
          template={PODCAST_INSTALLED}
          onClose={vi.fn()}
          uploadFiles={uploadFiles}
        />
      </ToastProvider>
    </SpaceTemplatesTestContext>,
  );

  const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
  await userEvent.upload(
    fileInput!,
    new File(["1\n00:00:01 Hi"], "episode104.srt", { type: "text/plain" }),
  );
  await page.getByRole("button", { name: "Next: Review" }).click();
  await page.getByRole("button", { name: "Confirm & create" }).click();

  // F5: Existing prior library event ID must NOT trigger an immediate unbounded poll loop.
  expect(getSubmissionStatus).not.toHaveBeenCalled();

  // F1: MacBook Pro disconnects while Mac mini stays connected -> destination stays bound to MacBook Pro,
  // Retry is disabled, and files are NEVER uploaded or sent to Mac mini.
  update({
    environments: [
      {
        environmentId: ENV_MACBOOK,
        label: "MacBook Pro",
        machineKind: "laptop",
        writable: true,
        connected: false,
      },
      {
        environmentId: ENV_MINI,
        label: "Mac mini",
        machineKind: "desktop",
        writable: true,
        connected: true,
      },
    ],
  });

  await expect.element(page.getByText(/Waiting for MacBook Pro to reconnect/)).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Retry with same request" }))
    .toBeDisabled();
  expect(uploadFiles).toHaveBeenCalledTimes(1);
  expect(uploadFiles).not.toHaveBeenCalledWith(
    expect.objectContaining({ environmentId: ENV_MINI }),
  );
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).not.toHaveBeenCalledWith(expect.objectContaining({ environmentId: ENV_MINI }));
});

it("requires explicit selection when initial computer loses projects and discards delayed status replies after switching computers (F1, F21)", async () => {
  await page.viewport(1440, 900);
  const onNavigate = vi.fn();
  let resolveMacBookStatus:
    | ((value: {
        readonly phase: "artifact_created";
        readonly submissionId: string;
        readonly threadId: ThreadId;
        readonly runId: RunId;
        readonly artifactId: typeof OpenArtifactId.Type;
      }) => void)
    | null = null;
  let submittedId = "";
  const submit = vi.fn().mockImplementation(({ input }: { input: { submissionId: string } }) => {
    submittedId = input.submissionId;
    return Promise.resolve({
      phase: "message_accepted" as const,
      submissionId: input.submissionId,
      threadId: ThreadId.make("thread-macbook-delayed"),
      runId: RunId.make("run-macbook-delayed"),
      messageId: MessageId.make("msg-macbook-delayed"),
    });
  });
  const getSubmissionStatus = vi.fn().mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveMacBookStatus = resolve;
      }),
  );

  const { world, update } = createTestWorld({
    installedByEnvironmentId: new Map([
      [ENV_MACBOOK, [PODCAST_INSTALLED]],
      [ENV_MINI, [PODCAST_INSTALLED]],
    ]),
    submit,
    getSubmissionStatus,
    onNavigate,
  });

  // Open without initialProjectId (marketplace entry point).
  await using _screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <ToastProvider>
        <TemplateUseDialog
          initialEnvironmentId={ENV_MACBOOK}
          template={PODCAST_INSTALLED}
          onClose={vi.fn()}
          uploadFiles={vi.fn().mockResolvedValue([])}
        />
      </ToastProvider>
    </SpaceTemplatesTestContext>,
  );

  // Fill required input so Next: Review would otherwise be enabled.
  const sourceInput = document.querySelector<HTMLTextAreaElement>("textarea");
  await userEvent.fill(sourceInput!, "https://youtu.be/ep104");

  // F1: MacBook Pro loses its projects while Mac mini still has projects -> MUST NOT fall back to Mac mini.
  update({
    projects: [
      {
        environmentId: ENV_MINI,
        id: PROJ_MINI,
        title: "mini-notes",
        workspaceRoot: "/tmp/mini-notes",
        defaultModelSelection: null,
        isScratch: false,
      },
    ],
  });
  await expect.element(page.getByRole("button", { name: "Next: Review" })).toBeDisabled();

  // Restore MacBook Pro's project, dispatch a submission, start a delayed status check, then switch to Mac mini.
  update({
    projects: [
      {
        environmentId: ENV_MACBOOK,
        id: PROJ_MACBOOK,
        title: "podcast-notes",
        workspaceRoot: "/tmp/podcast-notes",
        defaultModelSelection: null,
        isScratch: false,
      },
      {
        environmentId: ENV_MINI,
        id: PROJ_MINI,
        title: "mini-notes",
        workspaceRoot: "/tmp/mini-notes",
        defaultModelSelection: null,
        isScratch: false,
      },
    ],
  });
  await page.getByRole("button", { name: "Next: Review" }).click();
  await page.getByRole("button", { name: "Confirm & create" }).click();
  await page.getByRole("button", { name: "Check status" }).click();
  expect(getSubmissionStatus).toHaveBeenCalledTimes(1);

  // User goes back and explicitly switches destination to Mac mini while MacBook status is still in flight.
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("combobox", { name: "Target computer and project" }).click();
  await page.getByRole("option", { name: "mini-notes" }).click();

  // F21: Delayed artifact_created response from MacBook Pro resolves -> MUST be discarded (no navigation).
  resolveMacBookStatus!({
    phase: "artifact_created",
    submissionId: submittedId,
    threadId: ThreadId.make("thread-macbook-delayed"),
    runId: RunId.make("run-macbook-delayed"),
    artifactId: OpenArtifactId.make("art_stalemacbook01"),
  });
  await Promise.resolve();
  await Promise.resolve();
  await expect.element(page.getByRole("button", { name: "Next: Review" })).toBeEnabled();
  expect(onNavigate).not.toHaveBeenCalled();
});

it("keeps E3 computer tabs visible when switching to a computer with an empty catalog", async () => {
  await page.viewport(1440, 900);
  const { world } = createTestWorld({
    catalogByEnvironmentId: new Map([
      [
        ENV_MACBOOK,
        {
          entries: [PODCAST_ENTRY],
          cachedAt: "2026-12-26T10:00:00.000Z",
          fetchError: null,
          sourceLabel: "github:openartifactsai/open-artifacts-templates",
          repo: "openartifactsai/open-artifacts-templates",
        },
      ],
      [
        ENV_MINI,
        {
          entries: [],
          cachedAt: null,
          fetchError: null,
          sourceLabel: "github:openartifactsai/open-artifacts-templates",
          repo: "openartifactsai/open-artifacts-templates",
        },
      ],
    ]),
  });

  await using _screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <SidebarProvider>
        <ToastProvider>
          <SpaceTemplatesPage />
        </ToastProvider>
      </SidebarProvider>
    </SpaceTemplatesTestContext>,
  );

  // Switch to Mac mini (empty cache) -> tabs MUST stay visible so user can switch back to MacBook Pro.
  await page.getByRole("button", { name: "Mac mini" }).click();
  expect(document.querySelector('[data-templates-state="empty_first_entry"]')).not.toBeNull();
  expect(document.querySelector("[data-templates-host-tabs]")).not.toBeNull();
  await page.getByRole("button", { name: "MacBook Pro" }).click();
  await expect.element(page.getByText("Podcast Digest")).toBeVisible();
});

it("retries template icon loading after offline cache misses and transport failures once refreshed or reconnected", async () => {
  await page.viewport(1440, 900);
  const iconDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=";
  let online = false;
  const fetchImage = vi
    .fn()
    .mockImplementation(
      ({
        input,
      }: {
        input: { readonly slug: string; readonly path: string; readonly fetchMode: string };
      }) => {
        if (input.fetchMode === "cache_only") {
          // Simulate offline cache miss (podcast-digest) and transport error (explainer-video).
          if (input.slug === "explainer-video") {
            return Promise.reject(new Error("Host offline"));
          }
          return Promise.resolve({ dataUrl: null });
        }
        if (!online) {
          return Promise.reject(new Error("Transient transport error"));
        }
        return Promise.resolve({ dataUrl: iconDataUrl });
      },
    );
  const explainerWithIcon: MarketplaceTemplateEntry = {
    ...EXPLAINER_ENTRY,
    iconPath: "icon.svg",
  };
  const fetchCatalog = vi.fn().mockResolvedValue({
    entries: [PODCAST_ENTRY, explainerWithIcon],
    cachedAt: "2026-12-26T10:05:00.000Z",
    fetchError: null,
    sourceLabel: "github:openartifactsai/open-artifacts-templates",
    repo: "openartifactsai/open-artifacts-templates",
  });

  const { world } = createTestWorld({
    environments: [
      {
        environmentId: ENV_MACBOOK,
        label: "MacBook Pro",
        machineKind: "laptop",
        writable: true,
        connected: true,
      },
    ],
    catalogByEnvironmentId: new Map([
      [
        ENV_MACBOOK,
        {
          entries: [PODCAST_ENTRY, explainerWithIcon],
          cachedAt: "2026-12-26T10:00:00.000Z",
          fetchError: "Offline: could not reach GitHub",
          sourceLabel: "github:openartifactsai/open-artifacts-templates",
          repo: "openartifactsai/open-artifacts-templates",
        },
      ],
    ]),
    fetchImage,
    fetchCatalog,
  });

  await using _screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <SidebarProvider>
        <ToastProvider>
          <SpaceTemplatesPage />
        </ToastProvider>
      </SidebarProvider>
    </SpaceTemplatesTestContext>,
  );

  // Offline cached view requests cache_only icons and gets miss/failure without poisoning future retries.
  await vi.waitFor(() => {
    expect(fetchImage).toHaveBeenCalledWith(
      expect.objectContaining({
        environmentId: ENV_MACBOOK,
        input: expect.objectContaining({ slug: "podcast-digest", fetchMode: "cache_only" }),
      }),
    );
    expect(fetchImage).toHaveBeenCalledWith(
      expect.objectContaining({
        environmentId: ENV_MACBOOK,
        input: expect.objectContaining({ slug: "explainer-video", fetchMode: "cache_only" }),
      }),
    );
  });
  expect(document.querySelector(`img[src="${iconDataUrl}"]`)).toBeNull();

  // Refresh catalog once back online -> both icons retry with initial_if_empty and render.
  online = true;
  await page.getByRole("button", { name: "Refresh" }).click();
  await vi.waitFor(() => {
    expect(document.querySelectorAll(`img[src="${iconDataUrl}"]`).length).toBeGreaterThanOrEqual(2);
  });
  expect(fetchImage).toHaveBeenCalledWith(
    expect.objectContaining({
      environmentId: ENV_MACBOOK,
      input: expect.objectContaining({ slug: "podcast-digest", fetchMode: "initial_if_empty" }),
    }),
  );
  expect(fetchImage).toHaveBeenCalledWith(
    expect.objectContaining({
      environmentId: ENV_MACBOOK,
      input: expect.objectContaining({ slug: "explainer-video", fetchMode: "initial_if_empty" }),
    }),
  );
});

it("renders TemplateInstallRequestCard in pending state and collapses resolved states to WorkLogRow", async () => {
  const answerInstallRequest = vi
    .fn()
    .mockResolvedValue(
      AsyncResult.success({ status: "installed" as const, installedVersion: "2.8.0" }),
    );
  const { world } = createTestWorld({ answerInstallRequest });

  const at = DateTime.makeUnsafe("2026-12-26T10:00:00.000Z");
  const baseItem: TemplateInstallRequestItem = {
    id: TurnItemId.make("tpl-req-1"),
    threadId: ThreadId.make("thread-1"),
    runId: RunId.make("run-1"),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status: "waiting",
    title: null,
    startedAt: at,
    completedAt: null,
    updatedAt: at,
    type: "template_install_request",
    entryKey: "podcast-digest@open-artifacts",
    slug: "podcast-digest",
    name: "Podcast Digest",
    version: "2.8.0",
    base: "docs",
    repo: "openartifactsai/open-artifacts-templates",
    hostLabel: "MacBook Pro",
    reason: "Install this official template to format your podcast transcript.",
    safetySummary: "Pure template with no scripts or external links.",
    installStatus: "pending",
  };

  await using screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <TemplateInstallRequestCard environmentId={ENV_MACBOOK} item={baseItem} visibility="local" />
    </SpaceTemplatesTestContext>,
  );

  // Pending state matches SecretRequestCard layout: title, safety popover, Install & continue first, Not now second
  await expect
    .element(screen.getByText("Install official template · Podcast Digest"))
    .toBeVisible();
  const actionButtons = [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-v2-item-type="template_install_request"] button',
    ),
  ].map((btn) => btn.textContent?.trim() ?? "");
  const installIdx = actionButtons.findIndex((text) => text.includes("Install & continue"));
  const declineIdx = actionButtons.findIndex((text) => text.includes("Not now"));
  expect(installIdx).toBeGreaterThanOrEqual(0);
  expect(declineIdx).toBeGreaterThan(installIdx);

  await screen.getByRole("button", { name: "Install & continue" }).click();
  expect(answerInstallRequest).toHaveBeenCalledWith({
    environmentId: ENV_MACBOOK,
    input: {
      threadId: baseItem.threadId,
      turnItemId: baseItem.id,
      decision: "install",
    },
  });

  // Collapsed installed WorkLogRow
  await screen.rerender(
    <SpaceTemplatesTestContext value={world}>
      <TemplateInstallRequestCard
        environmentId={ENV_MACBOOK}
        item={{
          ...baseItem,
          status: "completed",
          installStatus: "installed",
          installedVersion: "2.8.0",
        }}
        visibility="local"
      />
    </SpaceTemplatesTestContext>,
  );
  await expect
    .element(
      screen.getByText(
        'Install official template "Podcast Digest" · Installed v2.8.0 on MacBook Pro',
      ),
    )
    .toBeVisible();
  expect(document.querySelector('button[type="button"]')).toBeNull();

  // Collapsed declined WorkLogRow
  await screen.rerender(
    <SpaceTemplatesTestContext value={world}>
      <TemplateInstallRequestCard
        environmentId={ENV_MACBOOK}
        item={{
          ...baseItem,
          status: "completed",
          installStatus: "declined",
        }}
        visibility="local"
      />
    </SpaceTemplatesTestContext>,
  );
  await expect
    .element(screen.getByText('Install official template "Podcast Digest" · Declined'))
    .toBeVisible();
});

it("exposes installed templates in SpaceCreateMenu without triggering marketplace fetches and opens F2-D dialog", async () => {
  await page.viewport(1440, 900);
  const fetchCatalog = vi.fn();
  const { world } = createTestWorld({
    environments: [
      {
        environmentId: ENV_MACBOOK,
        label: "MacBook Pro",
        machineKind: "laptop",
        writable: true,
        connected: true,
      },
    ],
    installedByEnvironmentId: new Map([[ENV_MACBOOK, [PODCAST_INSTALLED]]]),
    fetchCatalog,
  });

  await using screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <ToastProvider>
        <SpaceCreateMenu projectKey="all" onCreated={vi.fn()} />
      </ToastProvider>
    </SpaceTemplatesTestContext>,
  );

  await screen.getByRole("button", { name: "New" }).click();
  await expect.element(page.getByText("Installed templates")).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "Podcast Digest" })).toBeVisible();
  await expect
    .element(page.getByRole("menuitem", { name: "Browse official templates…" }))
    .toBeVisible();
  // Zero marketplace network fetch commands triggered by opening SpaceCreateMenu
  expect(fetchCatalog).not.toHaveBeenCalled();

  await page.getByRole("menuitem", { name: "Podcast Digest" }).click();
  await expect.element(page.getByRole("dialog", { name: "Podcast Digest" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Next: Review" })).toBeVisible();
});

it("discloses the HTTPS Google Fonts exception for Slides templates in detail and install dialogs", async () => {
  await page.viewport(1440, 900);
  const slidesEntry: MarketplaceTemplateEntry = {
    ...PODCAST_ENTRY,
    entryKey: "slides-editorial@open-artifacts",
    slug: "slides-editorial",
    uid: "open-artifacts:slides-editorial",
    name: "Editorial Slides",
    summary: "Editorial presentation starter.",
    description: "Official Slides template.",
    base: "slides",
    category: "slides",
    iconPath: null,
    installed: false,
    installedVersion: null,
    installedDigest: null,
    updateAvailable: false,
  };
  const previewInstall = vi.fn().mockResolvedValue({
    allowed: true,
    sha256: "b".repeat(64),
    id: "slides-editorial",
    uid: slidesEntry.uid,
    name: slidesEntry.name,
    version: slidesEntry.version,
    digest: slidesEntry.digest,
    base: "slides",
    bases: ["slides"],
    source: slidesEntry.entryKey,
    starterFiles: ["starter/deck.json"],
    skillSummary: null,
    warnings: [],
  });
  const cached = makeCachedCatalog({
    entries: [PODCAST_ENTRY, slidesEntry],
  });
  const { world } = createTestWorld({
    environments: [
      {
        environmentId: ENV_MACBOOK,
        label: "MacBook Pro",
        machineKind: "laptop",
        writable: true,
        connected: true,
      },
    ],
    catalogByEnvironmentId: new Map([[ENV_MACBOOK, cached]]),
    installedByEnvironmentId: new Map([[ENV_MACBOOK, []]]),
    previewInstall,
  });

  await using screen = await render(
    <SpaceTemplatesTestContext value={world}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceTemplatesPage />
        </SidebarProvider>
      </ToastProvider>
    </SpaceTemplatesTestContext>,
  );

  await screen.getByText("Editorial Slides").click();
  await expect
    .element(page.getByText(/Slides templates may load Google Fonts over HTTPS/))
    .toBeVisible();

  const detail = page.getByRole("complementary", { name: "Editorial Slides" });
  await detail.getByRole("button", { name: "Install" }).click();
  await expect
    .element(
      page.getByText(
        "Pure-template scan passed. Contains no scripts, custom pages, or other external links; Slides templates may load Google Fonts over HTTPS.",
      ),
    )
    .toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await screen.getByText("Podcast Digest").click();
  await expect
    .element(
      page.getByText(
        "No scripts or external links. Install counts stay off and Bottega never contacts open-artifacts.ai.",
      ),
    )
    .toBeVisible();
});
