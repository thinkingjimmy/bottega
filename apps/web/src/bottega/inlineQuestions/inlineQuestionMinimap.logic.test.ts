/**
 * [INPUT]: Pure minimap clustering helpers (`inlineQuestionMinimap.logic.ts`) and overlay placement math (`computeInlineQuestionOverlayPlacement`).
 * [OUTPUT]: Tests for minimap visibility, status, marker clustering, and overlay placement as a draft grows inside a chat card.
 * [POS]: Web logic unit test suite for Bottega Inline Questions minimap & placement (PR 3).
 * [PROTOCOL]: Update this header when making changes.
 */

import { MessageId, NonBlankString, NonNegativeInt } from "@t3tools/contracts/baseSchemas";
import {
  type InlineQuestionAnchorSummary,
  InlineQuestionId,
  type InlineQuestionTurnSummary,
} from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveTimelineMinimapItems,
  groupTimelineMinimapItems,
  type TimelineMinimapItem,
  timelineMinimapLocalDay,
} from "~/components/chat/timelineMinimapItems";

import {
  buildMinimapMarkerInlineQuestionStates,
  buildUnloadedInlineQuestionMarkerState,
  computeMinimapInlineQuestionLayout,
  IQ_MIN_BUBBLE_PITCH,
  shouldShowTimelineMinimapWithInlineQuestions,
  UNLOADED_EARLIER_IQ_MARKER_ID,
} from "./inlineQuestionMinimap.logic";
import { computeInlineQuestionOverlayPlacement } from "./inlineQuestionPlacement";

function makeItems(count: number, createdAtFor?: (index: number) => string): TimelineMinimapItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `turn-${index + 1}`,
    rowIndex: index * 2,
    createdAt:
      createdAtFor?.(index) ?? new Date(Date.UTC(2026, 11, 26, 10, 0, index)).toISOString(),
    userText: `Turn ${index + 1}`,
    assistantText: `Reply ${index + 1}`,
    assistantMessageIds: [MessageId.make(`msg:a${index + 1}`)],
  }));
}

function makeTurnSummary(
  turnOrdinal: number,
  counts: {
    totalCount: number;
    completedCount: number;
    unreadCount: number;
    activeGeneratingCount?: number;
  },
): InlineQuestionTurnSummary {
  return {
    turnOrdinal: NonNegativeInt.make(turnOrdinal),
    messageId: MessageId.make(`msg:a${turnOrdinal}`),
    totalCount: NonNegativeInt.make(counts.totalCount),
    completedCount: NonNegativeInt.make(counts.completedCount),
    unreadCount: NonNegativeInt.make(counts.unreadCount),
    activeGeneratingCount: NonNegativeInt.make(counts.activeGeneratingCount ?? 0),
    openCount: NonNegativeInt.make(counts.totalCount),
    latestUnreadQuestionId:
      counts.unreadCount > 0 ? InlineQuestionId.make(`iq:t${turnOrdinal}`) : null,
    latestQuestionPreview: `Question on turn ${turnOrdinal}`,
  };
}

function makeAnchor(
  turnOrdinal: number,
  counts: {
    totalCount: number;
    completedCount: number;
    unreadCount: number;
    activeGeneratingCount?: number;
  },
): InlineQuestionAnchorSummary {
  return {
    id: InlineQuestionId.make(`iq:t${turnOrdinal}`),
    messageId: MessageId.make(`msg:a${turnOrdinal}`),
    turnOrdinal: NonNegativeInt.make(turnOrdinal),
    anchorText: NonBlankString.make(`Anchor ${turnOrdinal}`),
    anchorStart: NonNegativeInt.make(0),
    anchorEnd: NonNegativeInt.make(8),
    anchorPrefix: "",
    anchorSuffix: "",
    anchorState: "anchored",
    totalCount: NonNegativeInt.make(counts.totalCount),
    completedCount: NonNegativeInt.make(counts.completedCount),
    unreadCount: NonNegativeInt.make(counts.unreadCount),
    activeGeneratingCount: NonNegativeInt.make(counts.activeGeneratingCount ?? 0),
    resolvedAt: null,
  };
}

function assertZeroOverlapAndMinPitch(
  bubbles: ReturnType<typeof computeMinimapInlineQuestionLayout>["bubbles"],
) {
  for (let i = 1; i < bubbles.length; i += 1) {
    const prev = bubbles[i - 1]!;
    const curr = bubbles[i]!;
    expect(curr.centerY - prev.centerY).toBeGreaterThanOrEqual(IQ_MIN_BUBBLE_PITCH - 1e-6);
    expect(curr.hitTop).toBeGreaterThanOrEqual(prev.hitBottom - 1e-6);
  }
}

describe("inlineQuestionMinimap.logic", () => {
  it("applies the single-turn exception and keeps generating-only turns neutral (completedCount === 0)", () => {
    expect(shouldShowTimelineMinimapWithInlineQuestions(0, false)).toBe(false);
    expect(shouldShowTimelineMinimapWithInlineQuestions(1, false)).toBe(false);
    expect(shouldShowTimelineMinimapWithInlineQuestions(1, true)).toBe(true);
    expect(shouldShowTimelineMinimapWithInlineQuestions(2, false)).toBe(true);

    const items = makeItems(1);
    const today = timelineMinimapLocalDay(Date.parse(items[0]!.createdAt));
    const markers = groupTimelineMinimapItems(items, today);

    // Generating only (`completedCount === 0`): stays neutral ("none"), no bubble and no blue dash.
    const genStates = buildMinimapMarkerInlineQuestionStates({
      items,
      markers,
      turns: [
        makeTurnSummary(1, {
          totalCount: 1,
          completedCount: 0,
          unreadCount: 0,
          activeGeneratingCount: 1,
        }),
      ],
      questions: [
        makeAnchor(1, {
          totalCount: 1,
          completedCount: 0,
          unreadCount: 0,
          activeGeneratingCount: 1,
        }),
      ],
      railHeightPx: 1,
    });
    expect(genStates[0]?.status).toBe("none");
    expect(computeMinimapInlineQuestionLayout({ markerStates: genStates }).bubbles).toHaveLength(0);

    // First unread answer arrives -> "unread" bubble.
    const unreadStates = buildMinimapMarkerInlineQuestionStates({
      items,
      markers,
      turns: [makeTurnSummary(1, { totalCount: 2, completedCount: 1, unreadCount: 1 })],
      questions: [makeAnchor(1, { totalCount: 2, completedCount: 1, unreadCount: 1 })],
      railHeightPx: 1,
    });
    expect(unreadStates[0]?.status).toBe("unread");
    expect(computeMinimapInlineQuestionLayout({ markerStates: unreadStates }).bubbles).toHaveLength(
      1,
    );

    // All answers read -> "read" blue dash, 0 bubbles.
    const readStates = buildMinimapMarkerInlineQuestionStates({
      items,
      markers,
      turns: [makeTurnSummary(1, { totalCount: 2, completedCount: 2, unreadCount: 0 })],
      questions: [makeAnchor(1, { totalCount: 2, completedCount: 2, unreadCount: 0 })],
      railHeightPx: 1,
    });
    expect(readStates[0]?.status).toBe("read");
    expect(computeMinimapInlineQuestionLayout({ markerStates: readStates }).bubbles).toHaveLength(
      0,
    );
  });

  it("clusters adjacent 8 px unread turns, locks centerY while viewing, and absorbs < 14 px new arrivals without overlap", () => {
    const items = makeItems(10);
    const today = timelineMinimapLocalDay(Date.parse(items[0]!.createdAt));
    const markers = groupTimelineMinimapItems(items, today);
    const railHeightPx = 9 * 8; // 8 px per step

    // Turns 4 and 5 (8 px apart) merge into 1 bubble at centerY = (24 + 32) / 2 = 28.
    const initialStates = buildMinimapMarkerInlineQuestionStates({
      items,
      markers,
      turns: [
        makeTurnSummary(4, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
        makeTurnSummary(5, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
      ],
      questions: [
        makeAnchor(4, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
        makeAnchor(5, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
      ],
      railHeightPx,
    });
    const initialLayout = computeMinimapInlineQuestionLayout({ markerStates: initialStates });
    expect(initialLayout.bubbles).toHaveLength(1);
    const bubble = initialLayout.bubbles[0]!;
    expect(bubble.centerY).toBeCloseTo(28, 3);
    expect(bubble.memberMarkerIds).toEqual(["turn-4", "turn-5"]);

    // Lock cluster while user views it: turn 4 becomes read, AND turn 6 arrives unread 12 px away
    // from lockedCenterY=28 (`y = 40`, `|40 - 28| = 12 < 14`).
    const lock = {
      clusterKey: bubble.key,
      lockedCenterY: bubble.centerY,
      memberMarkerIds: bubble.memberMarkerIds,
    };
    const midViewStates = buildMinimapMarkerInlineQuestionStates({
      items,
      markers,
      turns: [
        makeTurnSummary(4, { totalCount: 1, completedCount: 1, unreadCount: 0 }),
        makeTurnSummary(5, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
        makeTurnSummary(6, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
      ],
      questions: [
        makeAnchor(4, { totalCount: 1, completedCount: 1, unreadCount: 0 }),
        makeAnchor(5, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
        makeAnchor(6, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
      ],
      railHeightPx,
    });
    const lockedLayout = computeMinimapInlineQuestionLayout({
      markerStates: midViewStates,
      lock,
    });

    // Must remain 1 single bubble at exact lockedCenterY=28 containing read turn-4 + unread turn-5 + newly absorbed turn-6.
    expect(lockedLayout.bubbles).toHaveLength(1);
    expect(lockedLayout.bubbles[0]!.centerY).toBeCloseTo(28, 3);
    expect(lockedLayout.bubbles[0]!.memberMarkerIds).toEqual(["turn-4", "turn-5", "turn-6"]);
    assertZeroOverlapAndMinPitch(lockedLayout.bubbles);
  });

  it("maintains >= 14 px center pitch and 0.00 px hitbox overlap across 100-turn (2.42 px) and 160-turn (1.51 px) compression", () => {
    // 160 turns over ~240 px -> 1.509 px per step:
    // Turn 10 & Turn 19 are 9 steps apart (~13.58 px < 14 px) -> MUST merge into 1 bubble.
    // Turn 10 & Turn 20 are 10 steps apart (~15.09 px >= 14 px) -> stay 2 separate bubbles with 0.00 px overlap!
    const items160 = makeItems(160);
    const today = timelineMinimapLocalDay(Date.parse(items160[0]!.createdAt));
    const markers160 = groupTimelineMinimapItems(items160, today);
    const railHeight160 = 240;

    const nineStepsApart = computeMinimapInlineQuestionLayout({
      markerStates: buildMinimapMarkerInlineQuestionStates({
        items: items160,
        markers: markers160,
        turns: [
          makeTurnSummary(10, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
          makeTurnSummary(19, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
        ],
        questions: [],
        railHeightPx: railHeight160,
      }),
    });
    expect(nineStepsApart.bubbles).toHaveLength(1);

    const tenStepsApart = computeMinimapInlineQuestionLayout({
      markerStates: buildMinimapMarkerInlineQuestionStates({
        items: items160,
        markers: markers160,
        turns: [
          makeTurnSummary(10, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
          makeTurnSummary(20, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
          makeTurnSummary(50, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
          makeTurnSummary(51, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
          makeTurnSummary(52, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
        ],
        questions: [],
        railHeightPx: railHeight160,
      }),
    });
    expect(tenStepsApart.bubbles).toHaveLength(3);
    assertZeroOverlapAndMinPitch(tenStepsApart.bubbles);

    // 100 turns over 240 px (~2.42 px/step) with many clustered turns.
    const items100 = makeItems(100);
    const markers100 = groupTimelineMinimapItems(items100, today);
    const dense100 = computeMinimapInlineQuestionLayout({
      markerStates: buildMinimapMarkerInlineQuestionStates({
        items: items100,
        markers: markers100,
        turns: [5, 8, 12, 18, 25, 29, 40, 41, 42, 70, 75, 95].map((ordinal) =>
          makeTurnSummary(ordinal, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
        ),
        questions: [],
        railHeightPx: 240,
      }),
    });
    expect(dense100.bubbles.length).toBeGreaterThan(0);
    assertZeroOverlapAndMinPitch(dense100.bubbles);
  });

  it("aggregates unread-first status across collapsed multi-day minimap markers", () => {
    const todayTs = Date.UTC(2026, 11, 26, 12, 0, 0);
    const yesterdayTs = Date.UTC(2026, 11, 25, 12, 0, 0);
    const items = makeItems(5, (idx) =>
      new Date((idx < 3 ? yesterdayTs : todayTs) + idx * 60_000).toISOString(),
    );
    const today = timelineMinimapLocalDay(todayTs);
    const markers = groupTimelineMinimapItems(items, today);
    expect(markers).toHaveLength(3); // 1 collapsed yesterday marker + 2 today markers
    expect(markers[0]!.day).not.toBeNull();

    const states = buildMinimapMarkerInlineQuestionStates({
      items,
      markers,
      turns: [
        makeTurnSummary(1, { totalCount: 1, completedCount: 1, unreadCount: 0 }),
        makeTurnSummary(2, { totalCount: 1, completedCount: 1, unreadCount: 1 }),
      ],
      questions: [],
      railHeightPx: 16,
    });
    expect(states[0]?.status).toBe("unread");
    expect(states[0]?.unreadCount).toBe(1);
    expect(states[0]?.completedCount).toBe(2);
  });

  it("flips Scheme B overlay above low highlights without covering the excerpt and clamps inside multi-column card bounds", () => {
    const placedBelow = computeInlineQuestionOverlayPlacement({
      anchorRect: { top: 100, bottom: 120, left: 200, right: 320 },
      overlayWidth: 380,
      overlayHeight: 220,
      bounds: { top: 0, bottom: 800, left: 0, right: 1200 },
    });
    expect(placedBelow.placement).toBe("below");
    expect(placedBelow.top).toBeGreaterThanOrEqual(128);

    // Only the empty draft fits below. Opening above leaves space to type without switching sides.
    const nearBottom = {
      anchorRect: { top: 400, bottom: 420, left: 80, right: 240 },
      bounds: { top: 0, bottom: 600, left: 0, right: 800 },
      overlayWidth: 380,
    };
    const empty = computeInlineQuestionOverlayPlacement({ ...nearBottom, overlayHeight: 106 });
    const filled = computeInlineQuestionOverlayPlacement({ ...nearBottom, overlayHeight: 178 });
    expect(empty.placement).toBe("above");
    expect(filled.top + 178).toBe(empty.top + 106);

    // Near bottom of a narrow multi-column card (left=400..820, top=0..500):
    const placedAbove = computeInlineQuestionOverlayPlacement({
      anchorRect: { top: 410, bottom: 430, left: 680, right: 790 },
      overlayWidth: 380,
      overlayHeight: 220,
      bounds: { top: 0, bottom: 500, left: 400, right: 820 },
    });
    expect(placedAbove.placement).toBe("above");
    expect(placedAbove.top + 220).toBeLessThanOrEqual(410 - 8 + 1);
    expect(placedAbove.left).toBeGreaterThanOrEqual(412);
    expect(placedAbove.left + 380).toBeLessThanOrEqual(820 - 12);
  });

  it("uses only the current card's gutter, otherwise aligns the conversation to the comment button", () => {
    const input = {
      anchorRect: { top: 125, bottom: 145, left: 604, right: 640 },
      overlayWidth: 380,
      overlayHeight: 210,
      mode: "question",
      fromEdge: true,
      bounds: { top: 30, bottom: 700, left: 180, right: 1040 },
    } as const;
    expect(computeInlineQuestionOverlayPlacement(input)).toMatchObject({
      placement: "right",
      left: 648,
      top: 125,
    });
    const tight = { ...input, bounds: { ...input.bounds, right: 1039 } };
    expect(computeInlineQuestionOverlayPlacement(tight)).toMatchObject({
      placement: "below",
      left: 260,
      top: 153,
    });
    expect(computeInlineQuestionOverlayPlacement({ ...input, fromEdge: false })).toMatchObject({
      placement: "below",
      left: 604,
    });
    // A tall composer cannot fit above or below a centered button in a short card.
    const short = computeInlineQuestionOverlayPlacement({
      ...input,
      bounds: { top: 0, bottom: 420, left: 248, right: 660 },
      anchorRect: { ...input.anchorRect, top: 200, bottom: 220 },
      overlayHeight: 300,
    });
    expect(short.left + short.width).toBeLessThan(input.anchorRect.left);
    expect(short.left).toBeGreaterThanOrEqual(248);

    // A narrow card has no space on either side, but the history can scroll below the button.
    const narrow = computeInlineQuestionOverlayPlacement({
      ...input,
      bounds: { top: 0, bottom: 550, left: 0, right: 340 },
      anchorRect: { top: 265, bottom: 285, left: 286, right: 322 },
      overlayWidth: 316,
      overlayHeight: 300,
    });
    expect(narrow.top).toBeGreaterThan(285);
    expect(narrow.top + narrow.maxHeight).toBeLessThanOrEqual(550);
  });

  it("keeps the same side when an existing conversation loads and grows", () => {
    const input = {
      anchorRect: { top: 370, bottom: 390, left: 544, right: 580 },
      overlayWidth: 380,
      bounds: { top: 0, bottom: 720, left: 100, right: 650 },
      mode: "question",
      fromEdge: true,
    } as const;
    for (const overlayHeight of [90, 240, 460]) {
      expect(computeInlineQuestionOverlayPlacement({ ...input, overlayHeight })).toMatchObject({
        placement: "below",
        top: 398,
        maxHeight: 310,
      });
    }
  });

  it("never maps an unloaded turn-1 question onto the first loaded row of a paginated turn-41 timeline (F14)", () => {
    const paginatedItems: TimelineMinimapItem[] = Array.from({ length: 10 }, (_, index) => {
      const ordinal = 41 + index;
      return {
        id: `turn-${ordinal}`,
        rowIndex: index * 2,
        runOrdinal: ordinal,
        createdAt: new Date(Date.UTC(2026, 11, 26, 10, 0, ordinal)).toISOString(),
        userText: `Turn ${ordinal}`,
        assistantText: `Reply ${ordinal}`,
        assistantMessageIds: [MessageId.make(`msg:a${ordinal}`)],
      };
    });
    const today = timelineMinimapLocalDay(Date.parse(paginatedItems[0]!.createdAt));
    const markers = groupTimelineMinimapItems(paginatedItems, today);

    const states = buildMinimapMarkerInlineQuestionStates({
      items: paginatedItems,
      markers,
      turns: [makeTurnSummary(1, { totalCount: 1, completedCount: 1, unreadCount: 1 })],
      questions: [makeAnchor(1, { totalCount: 1, completedCount: 1, unreadCount: 1 })],
      railHeightPx: 90,
    });
    // Row 0 is turn 41, NOT turn 1: it must stay neutral!
    expect(states[0]?.status).toBe("none");
    expect(states.every((s) => s.status === "none")).toBe(true);

    // Unloaded turn-1 question stays reachable via the dedicated top-of-rail synthetic marker
    // (`turnIndices: []`, so clicking passes `turnItem: null` and invokes `onLoadEarlier`).
    const unloadedMarker = buildUnloadedInlineQuestionMarkerState({
      items: paginatedItems,
      markerStates: states,
      turns: [makeTurnSummary(1, { totalCount: 1, completedCount: 1, unreadCount: 1 })],
      questions: [makeAnchor(1, { totalCount: 1, completedCount: 1, unreadCount: 1 })],
    });
    expect(unloadedMarker?.markerId).toBe(UNLOADED_EARLIER_IQ_MARKER_ID);
    expect(unloadedMarker?.turnIndices).toEqual([]);
    const layoutWithUnloaded = computeMinimapInlineQuestionLayout({
      markerStates: states,
      unloadedMarkerState: unloadedMarker,
    });
    expect(layoutWithUnloaded.bubbles).toHaveLength(1);
    expect(layoutWithUnloaded.bubbles[0]?.turnIndices).toEqual([]);
    expect(layoutWithUnloaded.bubbles[0]?.questions[0]?.turnOrdinal).toBe(1);
    expect(layoutWithUnloaded.unloadedReadMarker).toBeNull();

    // Unloaded READ question also exposes a visible top-of-rail navigation target (`unloadedReadMarker`).
    const unloadedReadMarker = buildUnloadedInlineQuestionMarkerState({
      items: paginatedItems,
      markerStates: states,
      turns: [makeTurnSummary(1, { totalCount: 1, completedCount: 1, unreadCount: 0 })],
      questions: [makeAnchor(1, { totalCount: 1, completedCount: 1, unreadCount: 0 })],
    });
    const layoutWithUnloadedRead = computeMinimapInlineQuestionLayout({
      markerStates: states,
      unloadedMarkerState: unloadedReadMarker,
    });
    expect(layoutWithUnloadedRead.bubbles).toHaveLength(0);
    expect(layoutWithUnloadedRead.unloadedReadMarker?.markerId).toBe(UNLOADED_EARLIER_IQ_MARKER_ID);
    expect(layoutWithUnloadedRead.unloadedReadMarker?.questions[0]?.turnOrdinal).toBe(1);

    // `deriveTimelineMinimapItems` populates `runOrdinal` from runs metadata.
    const u41 = MessageId.make("msg:u41");
    const derived = deriveTimelineMinimapItems(
      [
        {
          kind: "message",
          id: "row-u41",
          message: {
            id: u41,
            role: "user",
            text: "Prompt 41",
            createdAt: "2026-12-26T10:00:41.000Z",
          } as never,
        } as never,
      ],
      [{ userMessageId: u41, ordinal: 41 }],
    );
    expect(derived[0]?.runOrdinal).toBe(41);
  });
});
