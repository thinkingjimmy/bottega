/**
 * [INPUT]: Space Base/Artifact fixtures, host App catalog snapshots, and simulated pull/dismiss gesture metrics.
 * [OUTPUT]: Unit test coverage for Variant A pinned card projection, responsive column sizing, and pull-down physics.
 * [POS]: Prevents regressions in the Threads pull-down Pinned second floor without requiring native runtime.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_BASE_APP_ID,
  EnvironmentId,
  ProjectId,
  baseTableRoute,
  type AppSummary,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  PINNED_PULL_CLOSE_THRESHOLD,
  PINNED_PULL_CLOSE_VELOCITY,
  PINNED_PULL_MAX_DISTANCE,
  PINNED_PULL_OPEN_THRESHOLD,
  buildPinnedFloorCards,
  iosPullOverscrollDistance,
  resolveIosCurtainSync,
  resolveIosPinnedHeaderMetrics,
  resolveIosPullDotsCenterY,
  resolveIosScrollTopInset,
  resolvePinnedGridMetrics,
  rubberBandPullDistance,
  shouldArmPinnedPull,
  shouldClosePinnedFloor,
  type PinnedFloorLabels,
} from "./pinnedFloor.logic";
import type { HostBaseCatalogSnapshot } from "./spaceScreen.logic";
import type { SpaceCreationKind, SpaceItem } from "./spaceTypes";

const envA = EnvironmentId.make("env-a");
const envB = EnvironmentId.make("env-b");
const projBottega = ProjectId.make("proj-bottega");
const projFinance = ProjectId.make("proj-finance");

const KIND_LABELS: Readonly<Record<SpaceCreationKind, string>> = {
  base: "Base",
  docs: "Docs",
  slides: "Slides",
  sheets: "Sheets",
  design: "Design",
  data: "Data",
  whiteboard: "Whiteboard",
  motion: "Motion",
  "design-system": "Design System",
};

const LABELS: PinnedFloorLabels = {
  kindLabel: (kind) => KIND_LABELS[kind],
  app: "App",
};

function makeApp(overrides: Partial<AppSummary> & Pick<AppSummary, "appId" | "name">): AppSummary {
  return {
    projectId: projBottega,
    projectName: "bottega",
    description: "",
    icon: "",
    builtIn: false,
    pinned: false,
    ...overrides,
  };
}

describe("buildPinnedFloorCards", () => {
  it("projects pinned Base tables, pinned Base app, project Apps, and Open Artifacts sorted by recency", () => {
    const spaceItems: SpaceItem[] = [
      {
        key: "base:env-a:proj-bottega:Tasks",
        kind: "base",
        creationKind: "base",
        environmentId: envA,
        projectId: projBottega,
        projectKey: "env-a:proj-bottega",
        projectName: "bottega",
        tableName: "Tasks",
        title: "Tasks",
        pinned: true,
        openedAt: 200,
        updatedAt: 200,
        createdAt: 100,
      },
      {
        key: "base:env-a:proj-bottega:Notes",
        kind: "base",
        creationKind: "base",
        environmentId: envA,
        projectId: projBottega,
        projectKey: "env-a:proj-bottega",
        projectName: "bottega",
        tableName: "Notes",
        title: "Notes",
        pinned: false,
        openedAt: 999,
        updatedAt: 999,
        createdAt: 100,
      },
      {
        key: "artifact:env-a:art_0000000001",
        kind: "artifact",
        creationKind: "slides",
        environmentId: envA,
        projectId: projBottega,
        projectKey: "env-a:proj-bottega",
        projectName: "bottega",
        artifactId: "art_0000000001",
        artifactType: "slides",
        title: "Q4 Review",
        pinned: true,
        openedAt: 400,
        updatedAt: 300,
        createdAt: 100,
      },
      {
        key: "artifact:env-a:art_0000000002",
        kind: "artifact",
        creationKind: "design",
        environmentId: envA,
        projectKey: "personal",
        projectName: "",
        artifactId: "art_0000000002",
        artifactType: "design",
        title: "Space Mockup",
        pinned: true,
        openedAt: 150,
        updatedAt: 150,
        createdAt: 100,
      },
    ];

    const baseCatalogs: HostBaseCatalogSnapshot[] = [
      {
        environmentId: envA,
        apps: [
          makeApp({
            appId: BOTTEGA_BASE_APP_ID,
            name: "Base",
            builtIn: true,
            pinned: true,
          }),
          makeApp({
            appId: "budget",
            name: "Budget",
            projectId: projFinance,
            projectName: "finance",
            pinned: true,
          }),
          makeApp({
            appId: "scratch",
            name: "Scratch",
            pinned: false,
          }),
        ],
      },
    ];

    const cards = buildPinnedFloorCards({
      spaceItems,
      baseCatalogs,
      openedAtByKey: new Map([["app:env-a:proj-finance:budget", 350]]),
      environmentNames: new Map([[envA, "Mac mini"]]),
      labels: LABELS,
    });

    expect(cards.map((card) => card.key)).toEqual([
      "artifact:env-a:art_0000000001",
      "app:env-a:proj-finance:budget",
      "base:env-a:proj-bottega:Tasks",
      "artifact:env-a:art_0000000002",
      "base-app:env-a:proj-bottega",
    ]);

    expect(cards[0]).toMatchObject({
      title: "Q4 Review",
      subtitle: "bottega",
      kindLabel: "Slides",
      tone: "orange",
      icon: "rectangle.on.rectangle",
    });
    expect(cards[1]).toMatchObject({
      title: "Budget",
      subtitle: "finance",
      kindLabel: "App",
      tone: "purple",
      icon: "macwindow",
    });
    expect(cards[2]).toMatchObject({
      title: "Tasks",
      subtitle: "bottega",
      kindLabel: "Base",
      tone: "blue",
      icon: "tablecells",
      target: {
        kind: "app",
        environmentId: envA,
        projectId: projBottega,
        appId: BOTTEGA_BASE_APP_ID,
        route: baseTableRoute("Tasks"),
      },
    });
    // Standalone Open Artifacts without a project show the host name instead of duplicating kindLabel.
    expect(cards[3]).toMatchObject({
      title: "Space Mockup",
      subtitle: "Mac mini",
      kindLabel: "Design",
      tone: "teal",
      icon: "paintbrush.pointed",
    });
    expect(cards[4]).toMatchObject({
      title: "Base",
      subtitle: "bottega",
      kindLabel: "Base",
      tone: "blue",
      icon: "square.grid.2x2",
    });
  });

  it("appends computer name to card subtitle only when multiple environments are present", () => {
    const spaceItems: SpaceItem[] = [
      {
        key: "base:env-a:proj-bottega:Tasks",
        kind: "base",
        creationKind: "base",
        environmentId: envA,
        projectId: projBottega,
        projectKey: "env-a:proj-bottega",
        projectName: "bottega",
        tableName: "Tasks",
        title: "Tasks",
        pinned: true,
        openedAt: 100,
        updatedAt: 100,
        createdAt: 100,
      },
      {
        key: "base:env-b:proj-finance:Expenses",
        kind: "base",
        creationKind: "base",
        environmentId: envB,
        projectId: projFinance,
        projectKey: "env-b:proj-finance",
        projectName: "finance",
        tableName: "Expenses",
        title: "Expenses",
        pinned: false,
        openedAt: 100,
        updatedAt: 100,
        createdAt: 100,
      },
    ];

    const cards = buildPinnedFloorCards({
      spaceItems,
      baseCatalogs: [],
      environmentNames: new Map([
        [envA, "MacBook Pro"],
        [envB, "Mac Studio"],
      ]),
      labels: LABELS,
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]?.subtitle).toBe("bottega · MacBook Pro");
  });

  it("preserves durable tableId, tableName, projectName, and environmentName on Base table pinned targets while keeping legacy entries without tableId valid", () => {
    const spaceItems: SpaceItem[] = [
      {
        key: "base:env-a:proj-finance:Expenses",
        kind: "base",
        creationKind: "base",
        environmentId: envA,
        projectId: projFinance,
        projectKey: "env-a:proj-finance",
        projectName: "Accounting",
        tableId: "tbl-expenses-001",
        tableName: "Expenses",
        title: "Expenses",
        pinned: true,
        openedAt: 300,
        updatedAt: 300,
        createdAt: 100,
      },
      {
        key: "base:env-a:proj-finance:LegacyTable",
        kind: "base",
        creationKind: "base",
        environmentId: envA,
        projectId: projFinance,
        projectKey: "env-a:proj-finance",
        projectName: "Accounting",
        tableName: "LegacyTable",
        title: "LegacyTable",
        pinned: true,
        openedAt: 200,
        updatedAt: 200,
        createdAt: 100,
      },
    ];

    const cards = buildPinnedFloorCards({
      spaceItems,
      baseCatalogs: [],
      environmentNames: new Map([[envA, "MacBook"]]),
      labels: LABELS,
    });

    expect(cards).toHaveLength(2);
    expect(cards[0]?.target).toEqual({
      kind: "app",
      environmentId: envA,
      projectId: projFinance,
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute("Expenses"),
      tableId: "tbl-expenses-001",
      tableName: "Expenses",
      projectName: "Accounting",
      environmentName: "MacBook",
    });
    expect(cards[1]?.target).toEqual({
      kind: "app",
      environmentId: envA,
      projectId: projFinance,
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute("LegacyTable"),
      tableName: "LegacyTable",
      projectName: "Accounting",
      environmentName: "MacBook",
    });
  });
});

describe("pull-down and dismiss physics", () => {
  it("applies rubber-band damping and caps maximum pull distance", () => {
    expect(rubberBandPullDistance(-20)).toBe(0);
    expect(rubberBandPullDistance(0)).toBe(0);
    expect(rubberBandPullDistance(60)).toBeCloseTo(51, 5);
    expect(rubberBandPullDistance(150)).toBeLessThan(150 * 0.85);
    expect(rubberBandPullDistance(1000)).toBe(PINNED_PULL_MAX_DISTANCE);
  });

  it("arms opening once pull distance crosses threshold", () => {
    expect(shouldArmPinnedPull(PINNED_PULL_OPEN_THRESHOLD - 1)).toBe(false);
    expect(shouldArmPinnedPull(PINNED_PULL_OPEN_THRESHOLD)).toBe(true);
  });

  it("closes on sufficient upward drag distance or upward fling velocity", () => {
    expect(shouldClosePinnedFloor(-10, -100)).toBe(false);
    expect(shouldClosePinnedFloor(-PINNED_PULL_CLOSE_THRESHOLD, 0)).toBe(true);
    expect(shouldClosePinnedFloor(-12, PINNED_PULL_CLOSE_VELOCITY)).toBe(true);
  });

  it("computes iOS pull overscroll relative to contentTopInset", () => {
    expect(iosPullOverscrollDistance(-106, 106)).toBe(0);
    expect(iosPullOverscrollDistance(-40, 106)).toBe(0);
    expect(iosPullOverscrollDistance(-186, 106)).toBe(80);
  });

  it("prefers positive native contentInset.top over fallback inset", () => {
    expect(resolveIosScrollTopInset(98, 60)).toBe(98);
    expect(resolveIosScrollTopInset(0, 60)).toBe(60);
    expect(resolveIosScrollTopInset(undefined, 60)).toBe(60);
  });

  it("keeps a two-column grid down to minimum split sidebar width and full-width phones", () => {
    const narrow = resolvePinnedGridMetrics(280);
    expect(narrow.columns).toBe(2);
    expect(narrow.horizontalPadding).toBe(10);
    expect(narrow.gap).toBe(8);
    expect(narrow.cardWidth).toBe(125);
    expect(narrow.cardWidth! * 2 + narrow.gap).toBeLessThanOrEqual(
      280 - narrow.horizontalPadding * 2,
    );

    const sidebar = resolvePinnedGridMetrics(340);
    expect(sidebar.columns).toBe(2);
    expect(sidebar.horizontalPadding).toBe(12);
    expect(sidebar.gap).toBe(8);
    expect(sidebar.cardWidth).toBe(153);

    const measuredSidebar = resolvePinnedGridMetrics(380, 355.5);
    expect(measuredSidebar.columns).toBe(2);
    expect(measuredSidebar.cardWidth).toBe(173);
    expect(measuredSidebar.cardWidth! * 2 + measuredSidebar.gap).toBeLessThanOrEqual(355.5);

    const phone = resolvePinnedGridMetrics(440);
    expect(phone.columns).toBe(2);
    expect(phone.horizontalPadding).toBe(16);
    expect(phone.gap).toBe(10);
    expect(phone.cardWidth).toBe(198);
  });

  it("aligns the iOS Pinned header to the real UIKit navigation bar on phones and split sidebars", () => {
    const phone = resolveIosPinnedHeaderMetrics({
      safeAreaTop: 62,
      contentTopInset: 116,
      inSidebar: false,
      surfaceWidth: 440,
    });
    expect(phone.restTop).toBe(62);
    expect(phone.restBarHeight).toBe(54);
    expect(phone.restTop + phone.restBarHeight).toBe(116);
    expect(phone.paddingStart).toBe(20);
    expect(phone.paddingEnd).toBe(20);

    // Standard-width phones (< 414pt) use UIKit's 16pt horizontal bar margins instead of Pro Max's 20pt.
    const compactPhone = resolveIosPinnedHeaderMetrics({
      safeAreaTop: 59,
      contentTopInset: 113,
      inSidebar: false,
      surfaceWidth: 393,
    });
    expect(compactPhone.restTop).toBe(59);
    expect(compactPhone.restBarHeight).toBe(54);
    expect(compactPhone.paddingStart).toBe(16);
    expect(compactPhone.paddingEnd).toBe(16);

    // iPad split sidebar navigation bar sits at safeAreaTop + 8 even when contentTopInset includes extra bottom padding (e.g. 88pt).
    const ipadSidebar = resolveIosPinnedHeaderMetrics({
      safeAreaTop: 24,
      contentTopInset: 88,
      inSidebar: true,
      surfaceWidth: 380,
    });
    expect(ipadSidebar.restTop).toBe(32);
    expect(ipadSidebar.restBarHeight).toBe(56);
    expect(ipadSidebar.restTop + ipadSidebar.restBarHeight).toBe(88);
    expect(ipadSidebar.paddingStart).toBe(16);
    expect(ipadSidebar.paddingEnd).toBe(10);

    // When the real UIKit brand view is measured in window coordinates (even when UIKit
    // constrains titleView height to ~38.5pt centered inside the 44pt bar), align by vertical center.
    const measuredSidebar = resolveIosPinnedHeaderMetrics({
      safeAreaTop: 24,
      contentTopInset: 86,
      inSidebar: true,
      surfaceWidth: 380,
      boundsLeft: 12,
      measuredBrandAnchor: { x: 28, y: 34.5, width: 83, height: 38.5 },
    });
    expect(measuredSidebar.restTop).toBe(31.75);
    expect(measuredSidebar.restBarHeight).toBe(54.25);
    expect(measuredSidebar.paddingStart).toBe(16);
    expect(measuredSidebar.paddingEnd).toBe(10);

    const measuredPhone = resolveIosPinnedHeaderMetrics({
      safeAreaTop: 62,
      contentTopInset: 116,
      inSidebar: false,
      surfaceWidth: 440,
      measuredBrandAnchor: { x: 20, y: 64.6667, width: 83, height: 38.6666 },
    });
    expect(measuredPhone.restTop).toBeCloseTo(62, 3);
    expect(measuredPhone.restBarHeight).toBeCloseTo(54, 3);
    expect(measuredPhone.paddingStart).toBe(20);
    expect(measuredPhone.paddingEnd).toBe(20);

    // Centered titles on older iOS can have large leading X; trailing padding stays independent.
    const centeredPhoneTitle = resolveIosPinnedHeaderMetrics({
      safeAreaTop: 47,
      contentTopInset: 103,
      inSidebar: false,
      surfaceWidth: 393,
      measuredBrandAnchor: { x: 155, y: 50, width: 83, height: 38 },
    });
    expect(centeredPhoneTitle.restTop).toBe(47);
    expect(centeredPhoneTitle.restBarHeight).toBe(56);
    expect(centeredPhoneTitle.paddingStart).toBe(155);
    expect(centeredPhoneTitle.paddingEnd).toBe(16);

    const standardSidebar = resolveIosPinnedHeaderMetrics({
      safeAreaTop: 24,
      contentTopInset: 68,
      inSidebar: true,
      surfaceWidth: 320,
    });
    expect(standardSidebar.restTop).toBe(24);
    expect(standardSidebar.restBarHeight).toBe(44);
    expect(standardSidebar.restTop + standardSidebar.restBarHeight).toBe(68);

    const narrowSidebar = resolveIosPinnedHeaderMetrics({
      safeAreaTop: 24,
      contentTopInset: 76,
      inSidebar: true,
      surfaceWidth: 300,
    });
    expect(narrowSidebar.restTop + narrowSidebar.restBarHeight).toBe(76);
    expect(narrowSidebar.paddingStart).toBe(14);
    expect(narrowSidebar.paddingEnd).toBe(10);
  });

  it("keeps the real iOS list flush below the descending Pinned header across the full transition", () => {
    const base = {
      restTop: 62,
      openOffset: 866,
      restBarHeight: 54,
      parkedHeight: 90,
      parkedTopPadding: 12,
    };
    const contentTopInset = base.restTop + base.restBarHeight;

    const atRest = resolveIosCurtainSync({ ...base, curtainY: base.restTop });
    expect(atRest.progress).toBe(0);
    expect(atRest.headerBandHeight).toBe(54);
    expect(atRest.headerTopPadding).toBe(0);
    expect(atRest.listTranslateY).toBe(0);
    expect(base.restTop + atRest.headerBandHeight).toBe(contentTopInset + atRest.listTranslateY);

    // At release with 80 pt of live overscroll, avoid snapping rows upward before the curtain catches up.
    const releaseWithOverscroll = resolveIosCurtainSync({
      ...base,
      curtainY: base.restTop,
      overscroll: 80,
    });
    expect(releaseWithOverscroll.listTranslateY).toBe(0);

    // As UIKit bounces back from 80 -> 60 -> 20 -> 0 pt while the curtain descends, subtract the remaining overscroll.
    const earlyEntry = resolveIosCurtainSync({ ...base, curtainY: 200, overscroll: 60 });
    expect(200 + earlyEntry.headerBandHeight).toBeCloseTo(
      contentTopInset + 60 + earlyEntry.listTranslateY,
      5,
    );

    const midY = 464;
    const midWithOverscroll = resolveIosCurtainSync({ ...base, curtainY: midY, overscroll: 20 });
    expect(midWithOverscroll.progress).toBeCloseTo(0.5, 5);
    expect(midWithOverscroll.headerTopPadding).toBeCloseTo(6, 5);
    expect(midY + midWithOverscroll.headerBandHeight).toBeCloseTo(
      contentTopInset + 20 + midWithOverscroll.listTranslateY,
      5,
    );

    const parked = resolveIosCurtainSync({ ...base, curtainY: base.openOffset, overscroll: 0 });
    expect(parked.progress).toBe(1);
    expect(parked.headerBandHeight).toBe(90);
    expect(parked.headerTopPadding).toBe(12);
    expect(base.openOffset + parked.headerBandHeight).toBe(956);
    expect(contentTopInset + parked.listTranslateY).toBe(956);
  });

  it("centers inline pull dots within the iOS overscroll gap below the navigation bar", () => {
    expect(resolveIosPullDotsCenterY(0, 116)).toBe(116);
    expect(resolveIosPullDotsCenterY(20, 116)).toBe(116);
    expect(resolveIosPullDotsCenterY(80, 116)).toBe(140);
    expect(resolveIosPullDotsCenterY(400, 116)).toBe(116 + PINNED_PULL_MAX_DISTANCE / 2 - 16);
  });
});
