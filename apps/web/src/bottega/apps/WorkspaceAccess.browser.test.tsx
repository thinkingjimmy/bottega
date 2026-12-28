/**
 * [INPUT]: Simulated host grants, a mounted draft and project file settings.
 * [OUTPUT]: Consent, stale document, lost permission and compact surface coverage.
 * [POS]: Exercises native Bottega controls without real accounts, projects or installed code.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { AppDetail, ProjectFileAccess, ProjectFileGrant } from "@t3tools/contracts/bottega";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render, act } from "../../../test/render";
import {
  FileSettingsContent,
  WorkspaceDocumentView,
  ViewOnly,
  useFileAuthority,
  type WorkspaceHost,
} from "./WorkspaceAccess";
const projectId = ProjectId.make("demo");
const target = {
  owner: { kind: "project" as const, projectId, appId: "notes" },
  environmentId: EnvironmentId.make("env"),
};
const rules = [{ directory: "notes", effect: "include" as const }];
const images = [{ directory: "public/images/websites", effect: "include" as const }];
const granted: ProjectFileAccess = {
  read: [{ directory: ".", effect: "include" }],
  write: rules,
  availableWrites: rules,
  version: { activationId: "first", snapshotId: "snapshot", grantRevision: 1 },
  writeLimits: [
    { operation: "writeText", directory: ".", direct: false, extensions: [], maxBytes: 1048576 },
  ],
  canManage: true,
  declinedReads: [],
  declinedWrites: [],
  pendingReads: [],
  pendingWrites: [],
  prompt: "none",
};
function fixture() {
  const changes = new EventTarget();
  const host: WorkspaceHost & {
    get: ReturnType<typeof vi.fn<WorkspaceHost["get"]>>;
    set: ReturnType<typeof vi.fn<WorkspaceHost["set"]>>;
  } = {
    canRead: true,
    denied: false,
    canManage: true,
    offline: false,
    session: "session",
    sessionGeneration: 1,
    subscribe: (notify: () => void) => {
      changes.addEventListener("grant", notify);
      return () => changes.removeEventListener("grant", notify);
    },
    verify: () => {},
    get: vi.fn(async () => ({ status: "ok" as const, access: state.access })),
    set: vi.fn(async (input: ProjectFileGrant) => {
      expect(input.ref).toEqual(target.owner);
      expect(input.version).toEqual(state.access.version);
      state.access = {
        ...granted,
        write: input.decision === "view_only" ? [] : rules,
        declinedWrites: input.decision === "keep_current" ? images : [],
      };
      return { status: "ok" as const, access: state.access };
    }),
  } satisfies WorkspaceHost;
  const state = { access: granted };
  const load = vi.fn(async (grant: ProjectFileAccess) => {
    const detail: AppDetail = {
      ...target.owner,
      name: "Notes",
      projectName: "Demo",
      pinned: false,
      builtIn: false,
      version: 1,
      description: "",
      icon: "book",
      accessExpiresAt: Date.now() + 300000,
      entryUrl: "/notes",
      fileUrlPrefix: "/",
      runtimeVersion: "1",
      snapshotId: grant.version.snapshotId,
      activationId: grant.version.activationId,
      manifest: {
        id: "notes",
        name: "Notes",
        description: "",
        version: 1,
        entry: "index.html",
        tables: [],
        sdk: "1",
        projectFiles: { read: ["."], write: ["notes"] },
      },
    };
    return { detail };
  });
  function Harness({ width, settings }: { width: number; settings?: boolean }) {
    const control = useFileAuthority(target, host);
    if (settings) return <FileSettingsContent control={control} />;
    return (
      <div style={{ width }} className="flex h-[440px] flex-col">
        <WorkspaceDocumentView
          control={control}
          {...target}
          name="Notes"
          projectName="Demo"
          load={load}
        >
          {({ detail }, frame) => (
            <div key={detail.activationId} data-version={detail.activationId}>
              <input aria-label="Draft" readOnly={frame.paused || !frame.access.write.length} />
              {!frame.access.write.length ? <ViewOnly /> : null}
            </div>
          )}
        </WorkspaceDocumentView>
      </div>
    );
  }
  return {
    host,
    state,
    load,
    notify: () =>
      act(() => {
        changes.dispatchEvent(new Event("grant"));
      }),
    harness: (width = 320) => <Harness width={width} />,
    settings: <Harness width={320} settings />,
  };
}
const revisit = () =>
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
it.each([320, 480])(
  "asks before opening at %i px and only rejects the new scope",
  async (width) => {
    const { harness, state, load } = fixture();
    state.access = {
      ...granted,
      prompt: "first",
      write: [],
      pendingWrites: rules,
      version: { ...granted.version, grantRevision: null },
    };
    await using screen = await render(harness(width));
    await expect.element(screen.getByText("Entire project folder")).toBeVisible();
    expect(load).not.toHaveBeenCalled();
    expect(screen.container.firstElementChild!.scrollWidth).toBeLessThanOrEqual(width);
    await userEvent.click(screen.getByRole("button", { name: "Allow viewing only" }));
    await expect.element(screen.getByText("View only")).toBeVisible();
    expect(load).toHaveBeenCalledTimes(1);
    state.access = { ...granted, prompt: "upgrade", pendingWrites: images };
    await revisit();
    await expect.element(screen.getByText("public/images/websites")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Keep current access" }));
    await expect.element(screen.getByRole("textbox")).not.toHaveAttribute("readonly");
    expect(state.access.declinedWrites).toEqual(images);
    expect(state.access.write).toEqual(rules);
    expect(load).toHaveBeenCalledTimes(1);
  },
);
it("retains input on write loss, reconnect and same-snapshot restore until the author reopens", async () => {
  const { host, state, load, harness } = fixture();
  await using screen = await render(harness());
  const textbox = screen.getByRole("textbox");
  await userEvent.fill(textbox, "Unsynced");
  state.access = { ...granted, write: [], reason: "view_only" };
  await revisit();
  await expect.element(textbox).toHaveAttribute("readonly");
  await expect.element(textbox).toHaveValue("Unsynced");
  host.offline = true;
  await screen.rerender(harness());
  await expect.element(screen.getByRole("alert")).toBeVisible();
  host.offline = false;
  host.sessionGeneration++;
  host.canRead = false;
  await screen.rerender(harness());
  await expect.element(textbox).toHaveValue("Unsynced");
  await expect.element(textbox).toHaveAttribute("readonly");
  host.canRead = true;
  await screen.rerender(harness());
  await expect.element(screen.getByRole("button", { name: "Reopen" })).toBeVisible();
  await expect.element(textbox).toHaveValue("Unsynced");
  expect(load).toHaveBeenCalledTimes(1);
  state.access = { ...granted, version: { ...granted.version, activationId: "restored" } };
  await revisit();
  await expect.element(textbox).toHaveValue("Unsynced");
  await userEvent.click(screen.getByRole("button", { name: "Reopen" }));
  await expect.element(textbox).toHaveValue("");
  expect(screen.container.querySelector('[data-version="restored"]')).not.toBeNull();
  host.canRead = false;
  host.denied = true;
  await screen.rerender(harness());
  await expect.element(screen.getByRole("alert")).toBeVisible();
  expect(screen.getByRole("alert").element().textContent).toContain(
    "This device cannot read project files.",
  );
  expect(screen.container.querySelector("input")).toBeNull();
});
it.each([
  ["en", "Check access again"],
  ["zh", "重新检查权限"],
])("does not request a grant without device read access in %s", async (locale, label) => {
  const { host, harness, load } = fixture();
  host.canRead = false;
  await using screen = await render(harness(), { locale });
  await expect.element(screen.getByRole("button", { name: label })).toBeVisible();
  expect(host.get).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
});
it("shows partial scope and keeps a single switch for all project writes", async () => {
  const { host, settings, state } = fixture();
  state.access = { ...granted, declinedWrites: images, availableWrites: [...rules, ...images] };
  await using screen = await render(settings);
  await expect.element(screen.getByText("Not allowed")).toBeVisible();
  await expect.element(screen.getByText("public/images/websites")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Allow all listed changes" }));
  await userEvent.click(screen.getByRole("switch"));
  await expect.element(screen.getByRole("switch")).not.toBeChecked();
  expect(host.set.mock.calls.map(([input]) => input.decision)).toEqual([
    "allow_all_writes",
    "view_only",
  ]);
});
it("masks a revoked document even if a previous permission query finishes late", async () => {
  const { host, harness, notify, load } = fixture();
  await using screen = await render(harness());
  await expect.element(screen.getByRole("textbox")).toBeVisible();
  const late = Promise.withResolvers<Awaited<ReturnType<WorkspaceHost["get"]>>>();
  host.get.mockImplementationOnce(() => late.promise);
  await notify();
  host.get.mockResolvedValueOnce({ status: "permission_denied" });
  await notify();
  await expect.element(screen.getByRole("alert")).toBeVisible();
  await act(async () => {
    late.resolve({ status: "ok", access: granted });
    await late.promise;
  });
  expect(screen.container.querySelector("input")).toBeNull();
  expect(load).toHaveBeenCalledTimes(1);
});
it("allows additional reading independently while preserving a previous view-only decision", async () => {
  const { host, state, harness, load } = fixture();
  state.access = { ...granted, read: [], write: [], declinedReads: rules, reason: "needs_read" };
  host.set.mockImplementationOnce(async ({ decision }) => {
    expect(decision).toBe("allow_reads");
    state.access = { ...granted, write: [], read: rules, reason: "view_only" };
    return { status: "ok", access: state.access };
  });
  await using screen = await render(harness());
  await expect.element(screen.getByText("This version needs new read access.")).toBeVisible();
  expect(load).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Allow additional reading" }));
  await expect.element(screen.getByRole("textbox")).toHaveAttribute("readonly");
  expect(state.access.write).toEqual([]);
});
it("requires a matching activation before mounting even when the snapshot matches", async () => {
  const { load, harness } = fixture();
  const detail = await load({
    ...granted,
    version: { ...granted.version, activationId: "earlier" },
  });
  load.mockResolvedValueOnce(detail);
  await using screen = await render(harness());
  await expect.element(screen.getByRole("alert")).toBeVisible();
  expect(screen.container.querySelector("input")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await expect.element(screen.getByRole("textbox")).toBeVisible();
});
