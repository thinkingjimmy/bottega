/**
 * [INPUT]: Recent artifact pages from multiple computers, desktop opens, revisions, and mobile visits.
 * [OUTPUT]: Coverage of preload ranking, cache promotion, session isolation, early selection changes, active edits, and eviction.
 * [POS]: Guards the shared mobile artifact policy independently of native view lifetime.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import {
  artifactPage,
  artifactScreenPages,
  createArtifactPresenter,
  planArtifactPreloads,
  rememberArtifact,
  validRecentArtifacts,
} from "./recentArtifacts.logic";

function page(
  index: number,
  computer = "a",
  revision = "v1",
  desktopAt = 0,
  sessionId = "signed-in",
  origin = "http://127.0.0.1:9123",
) {
  const environmentId = EnvironmentId.make(computer);
  const id = "art_000000000" + index;
  return artifactPage({
    environmentId,
    sessionId,
    origin,
    desktopAt,
    summary: {
      id,
      type: "docs",
      title: "Report",
      projectId: null,
      projectName: null,
      threadId: null,
      root: "project",
      pinned: false,
      threadTitle: null,
      threadState: "none",
      createdAt: "2026-12-21T00:00:00.000Z",
      updatedAt: "2026-12-21T00:00:00.000Z",
      openedAt: index ? "2026-12-21T0" + index + ":00:00.000Z" : null,
      contentAt: revision,
      thumbnailUrl: "/preview/" + id,
    },
  })!;
}

describe("recent artifacts", () => {
  it("reveals only a retained revision before React commits and accepts one tap at a time", () => {
    const retained = page(1);
    const replacement = page(2);
    const events: string[] = [];
    const present = createArtifactPresenter(
      [retained, replacement],
      ({ page }) => events.push("native " + page.sessionKey),
      ({ page }) => {
        events.push("react " + page.key);
        return () => {
          events.push("closed");
          return true;
        };
      },
    );
    expect(present({ page: page(1, "a", "v2"), from: "space" })).toBe(false);
    expect(present({ page: page(3), from: "pinned" })).toBe(false);
    expect(events).toEqual([]);
    const dismiss = present({ page: retained, from: "space" });
    expect(present({ page: retained, from: "space" })).toBeTruthy();
    expect(events).toEqual(["native " + retained.sessionKey, "react " + retained.key]);
    // A corrected response can replace the first selection before React has committed it.
    expect(dismiss && dismiss()).toBe(true);
    present({ page: replacement, from: "pinned" });
    expect(events.slice(2)).toEqual([
      "closed",
      "native " + replacement.sessionKey,
      "react " + replacement.key,
    ]);
  });

  it("reserves one desktop page across computers and limits lighter previews to five real opens", () => {
    const desktop = page(1, "b", "v1", 200);
    const mobile = page(9);
    const pages = [
      page(0),
      page(1, "a", "v1", 100),
      desktop,
      mobile,
      ...[2, 3, 4, 5, 6, 7, 8].map((i) => page(i)),
    ];
    const plan = planArtifactPreloads(pages, [mobile]);
    expect(plan.editor).toBe(desktop);
    expect(plan.previews.map((entry) => entry.url)).toEqual(
      [8, 7, 6, 5, 4].map((i) => page(i).url),
    );
    expect(planArtifactPreloads([page(0), desktop], [desktop])).toEqual({
      editor: null,
      previews: [],
    });
  });

  it("promotes a warmed page on tap without displacing two phone pages during a desktop preload", () => {
    const first = page(1);
    const second = page(2);
    const third = page(3);
    const warm = rememberArtifact([second, first], third, "desktop");
    expect(warm).toEqual([second, first, { ...third, preloaded: true }]);
    expect(rememberArtifact(warm, first, "mobile")).toEqual([
      first,
      second,
      { ...third, preloaded: true },
    ]);
    expect(rememberArtifact(warm, third, "mobile")).toEqual([third, second]);
    expect(rememberArtifact(warm, page(4), "desktop")).toEqual([
      second,
      first,
      { ...page(4), preloaded: true },
    ]);
  });

  it("does not keep an obsolete desktop page when the new desktop choice is already open on the phone", () => {
    const phone = page(2, "a", "v1", 200);
    const desktop = page(1, "a", "v1", 100);
    const recent = rememberArtifact([phone], desktop, "desktop");
    expect(validRecentArtifacts(recent, [desktop, phone])).toEqual([phone]);
  });

  it("keeps the visible editor across catalog changes and frees it on close", () => {
    const editing = page(1);
    const other = page(2);
    const changed = page(1, "a", "v2");
    const recent = [other, editing];
    expect(artifactScreenPages(recent, editing)).toEqual(recent);
    expect(artifactScreenPages([other, changed], editing)).toEqual([other, editing]);
    expect(artifactScreenPages([other, changed], null)).toEqual([other, changed]);
    expect(artifactScreenPages([], editing)).toEqual([editing]);
    expect(artifactScreenPages([], null)).toEqual([]);
  });

  it("allows only daemon loopback addresses and exact artifact paths for automatic loads", () => {
    const item = page(1);
    const input = { ...item, sessionId: "session" };
    for (const origin of [
      "https://example.com",
      "http://127.0.0.1:4000/other",
      "http://127.0.0.1:70000",
    ]) {
      expect(artifactPage({ ...input, origin })).toBeNull();
    }
    expect(
      artifactPage({ ...input, summary: { ...item.summary, id: "art_0123456789/extra" } }),
    ).toBeNull();
  });

  it("discards removed, edited, moved, or reauthenticated pages without losing another computer's copy", () => {
    const first = page(1);
    const other = page(1, "b");
    const retained = [first, other];
    for (const next of [
      page(1, "a", "v2"),
      page(2),
      page(1, "a", "v1", 0, "new-session"),
      page(1, "a", "v1", 0, "signed-in", "http://127.0.0.1:9200"),
    ]) {
      expect(validRecentArtifacts(retained, [next, other])).toEqual([other]);
    }
    expect(validRecentArtifacts(retained, [])).toEqual([]);
  });
});
