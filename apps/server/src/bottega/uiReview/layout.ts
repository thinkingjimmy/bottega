/**
 * [INPUT]: Concise UI Journey spec (single-theme or dual-theme) and local screenshot directory.
 * [OUTPUT]: Valid v2 JourneyDocument with hydrated PNG/JPEG/WebP dimensions, SHA-256 digests, spine coordinates, and non-overlapping branches.
 * [POS]: Pure-Node auto-layout engine embedded from BIAsia/ui-journey-review (MIT), extended for single-theme journeys.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Pure Node zero-dependency layout engine.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { inspectImage } from "./image.ts";
import type {
  JourneyBranch,
  JourneyDefaultProvenance,
  JourneyDocument,
  JourneyEdge,
  JourneyNode,
  JourneyPlatform,
  JourneyPoint,
  JourneyProvenance,
  JourneyScreen,
  JourneySpec,
  JourneySpecNode,
  JourneySpecScreen,
  JourneyTheme,
  JourneyVariant,
} from "./types.ts";

const DEFAULT_MOBILE_W = 200;
const DEFAULT_DESKTOP_W = 440;
const DEFAULT_DECISION_W = 160;
const DEFAULT_TEXT_W = 220;
const HEADER_H = 54;
const DECISION_H = 76;
const TEXT_H = 88;
const SPINE_GAP = 104;
const BRANCH_COL_GAP = 56;
const BRANCH_LABELED_COL_GAP = 104;
const BRANCH_ROW_GAP = 48;
const BRANCH_PAD_X = 28;
const BRANCH_PAD_TOP = 64;
const BRANCH_PAD_BOTTOM = 28;
const BRANCH_SIBLING_GAP = 36;
const CANVAS_PAD_X = 56;
const CANVAS_PAD_Y = 56;
const ALLOWED_THEMES = new Set<string>(["light", "dark"]);

function isSubPath(child: string, parent: string): boolean {
  const rel = NodePath.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !NodePath.isAbsolute(rel));
}

function assertSafeAssetSrc(key: string, src: unknown): asserts src is string {
  if (typeof src !== "string" || src.length === 0 || src.includes("\\")) {
    throw new Error(`${key}: capture path must be inside assets/`);
  }
  const parts = src.split("/").filter(Boolean);
  if (
    NodePath.isAbsolute(src) ||
    parts[0] !== "assets" ||
    parts.some((segment) => segment.startsWith(".") || segment === "..")
  ) {
    throw new Error(`${key}: capture path must be inside assets/`);
  }
}

function primaryVariant(screen: JourneyScreen | undefined): JourneyVariant | undefined {
  return screen?.variants.light ?? screen?.variants.dark;
}

function estimateScreenHeight(screen: JourneyScreen | undefined, width: number): number {
  const v = primaryVariant(screen);
  const aspect =
    v?.width && v?.height ? v.height / v.width : screen?.platform === "mobile" ? 2.15 : 0.64;
  return HEADER_H + Math.round(width * aspect);
}

function defaultWidthForNode(
  node: JourneySpecNode,
  screens: Record<string, JourneyScreen>,
  defaultPlatform: JourneyPlatform,
): number {
  if (node.width) return node.width;
  if (node.kind === "decision") return DEFAULT_DECISION_W;
  if (node.kind === "text") return DEFAULT_TEXT_W;
  const screen = node.screen ? screens[node.screen] : undefined;
  const platform = screen?.platform ?? defaultPlatform;
  return platform === "mobile" ? DEFAULT_MOBILE_W : DEFAULT_DESKTOP_W;
}

function estimateNodeHeight(
  node: JourneySpecNode,
  screens: Record<string, JourneyScreen>,
  width: number,
): number {
  if (node.kind === "decision") return DECISION_H;
  if (node.kind === "text") return TEXT_H;
  return estimateScreenHeight(node.screen ? screens[node.screen] : undefined, width);
}

async function hydrateScreens(
  rawScreens: Readonly<Record<string, JourneySpecScreen>> | undefined,
  options: {
    readonly baseDir?: string | undefined;
    readonly defaultProvenance?: Partial<JourneyDefaultProvenance> | undefined;
  },
): Promise<Record<string, JourneyScreen>> {
  const screens: Record<string, JourneyScreen> = {};
  const resolvedBaseDir = options.baseDir ? NodePath.resolve(options.baseDir) : undefined;
  const realBaseDir = resolvedBaseDir
    ? await NodeFSP.realpath(resolvedBaseDir).catch(() => resolvedBaseDir)
    : undefined;

  for (const [key, screen] of Object.entries(rawScreens ?? {})) {
    const rawVariants = screen?.variants;
    if (!rawVariants || typeof rawVariants !== "object" || Array.isArray(rawVariants)) {
      throw new Error(`${key}: variants object is required`);
    }
    const keys = Object.keys(rawVariants).filter(
      (k) => rawVariants[k as JourneyTheme] !== undefined,
    );
    if (keys.length === 0) {
      throw new Error(`${key}: at least one light or dark variant is required`);
    }
    for (const k of keys) {
      if (!ALLOWED_THEMES.has(k)) {
        throw new Error(`${key}: unsupported theme variant "${k}" (expected light or dark)`);
      }
    }

    const variants: { light?: JourneyVariant; dark?: JourneyVariant } = {};
    for (const theme of ["light", "dark"] as const) {
      const raw = rawVariants[theme];
      if (!raw) continue;
      assertSafeAssetSrc(key, raw.src);
      let width = raw.width;
      let height = raw.height;
      let sha256 = raw.sha256;
      if (resolvedBaseDir && realBaseDir && (!width || !height || !sha256)) {
        const candidate = NodePath.resolve(resolvedBaseDir, raw.src);
        if (!isSubPath(candidate, resolvedBaseDir)) {
          throw new Error(`${key}: missing or external capture`);
        }
        let realCandidate: string;
        try {
          realCandidate = await NodeFSP.realpath(candidate);
        } catch {
          throw new Error(`${key}: missing or external capture`);
        }
        if (!isSubPath(realCandidate, realBaseDir)) {
          throw new Error(`${key}: missing or external capture`);
        }
        const info = await inspectImage(realCandidate);
        width = width ?? info.width;
        height = height ?? info.height;
        sha256 = sha256 ?? info.sha256;
      }
      const provenance = {
        ...options.defaultProvenance,
        ...raw.provenance,
        theme,
      } as JourneyProvenance;
      variants[theme] = {
        src: raw.src,
        width: width as number,
        height: height as number,
        sha256: sha256 as string,
        ...(raw.lqip !== undefined ? { lqip: raw.lqip } : {}),
        provenance,
      };
    }

    const { variants: _ignored, ...rest } = screen;
    screens[key] = { ...rest, variants };
  }
  return screens;
}

interface PlacedItem {
  readonly node: JourneyNode & { readonly nextLabel?: string | undefined };
  readonly width: number;
  readonly height: number;
}

function routeBranchEdge(
  fromItem: PlacedItem,
  toItem: PlacedItem,
  opts: {
    readonly isFromSpine?: boolean;
    readonly isFirstBranchNode?: boolean;
    readonly branchBoxY?: number;
  } = {},
): { readonly points: JourneyPoint[]; readonly labelAt: JourneyPoint } {
  const { isFromSpine = false, isFirstBranchNode = false, branchBoxY = 0 } = opts;
  const fromNode = fromItem.node;
  const fromW = fromItem.width;
  const fromH = fromItem.height;
  const toNode = toItem.node;
  const toW = toItem.width;
  const toH = toItem.height;

  if (isFromSpine) {
    const ax = Math.round(fromNode.x + fromW / 2);
    const ay = fromNode.y + fromH + 52;
    const bx = Math.round(toNode.x + toW / 2);
    const by = isFirstBranchNode ? branchBoxY : toNode.y;
    const midY = Math.round((ay + by) / 2);
    const points: JourneyPoint[] =
      ax === bx
        ? [
            [ax, ay],
            [bx, by],
          ]
        : [
            [ax, ay],
            [ax, midY],
            [bx, midY],
            [bx, by],
          ];
    const labelAt: JourneyPoint = [Math.round((ax + bx) / 2), ax === bx ? midY : midY - 18];
    return { points, labelAt };
  }

  const overlapTop = Math.max(fromNode.y, toNode.y);
  const overlapBot = Math.min(fromNode.y + fromH, toNode.y + toH);
  if (overlapTop < overlapBot && (fromNode.x + fromW <= toNode.x || toNode.x + toW <= fromNode.x)) {
    const midY = Math.round((overlapTop + overlapBot) / 2);
    const [x1, x2] =
      fromNode.x + fromW <= toNode.x
        ? [fromNode.x + fromW, toNode.x]
        : [fromNode.x, toNode.x + toW];
    return {
      points: [
        [x1, midY],
        [x2, midY],
      ],
      labelAt: [Math.round((x1 + x2) / 2), midY - 20],
    };
  }

  if (toNode.y + toH <= fromNode.y) {
    const ax = Math.round(fromNode.x + fromW / 2);
    const ay = fromNode.y;
    const bx = Math.round(toNode.x + toW / 2);
    const by = toNode.y + toH;
    const midY = Math.round((ay + by) / 2);
    const points: JourneyPoint[] =
      ax === bx
        ? [
            [ax, ay],
            [bx, by],
          ]
        : [
            [ax, ay],
            [ax, midY],
            [bx, midY],
            [bx, by],
          ];
    return { points, labelAt: [Math.round((ax + bx) / 2), midY] };
  }

  const ax = Math.round(fromNode.x + fromW / 2);
  const ay = fromNode.y + fromH;
  const bx = Math.round(toNode.x + toW / 2);
  const by = toNode.y;
  const midY = Math.round((ay + by) / 2);
  const points: JourneyPoint[] =
    ax === bx
      ? [
          [ax, ay],
          [bx, by],
        ]
      : [
          [ax, ay],
          [ax, midY],
          [bx, midY],
          [bx, by],
        ];
  return { points, labelAt: [Math.round((ax + bx) / 2), midY] };
}

export interface LayoutJourneyOptions {
  readonly baseDir?: string | undefined;
  readonly defaultProvenance?: Partial<JourneyDefaultProvenance> | undefined;
  readonly spineGap?: number | undefined;
  readonly maxBranchCols?: number | undefined;
}

/**
 * Automatically compute non-overlapping spine, edge, and collapsible-branch coordinates
 * and hydrate PNG/JPEG/WebP dimensions and SHA-256 checksums from `baseDir`.
 */
export async function layoutJourney(
  spec: JourneySpec,
  options: LayoutJourneyOptions = {},
): Promise<JourneyDocument> {
  const spineGap = options.spineGap ?? SPINE_GAP;
  const defaultPlatform: JourneyPlatform = spec.platform ?? "desktop-web";
  const defaultProvenance =
    spec.defaultProvenance || options.defaultProvenance
      ? { ...spec.defaultProvenance, ...options.defaultProvenance }
      : undefined;
  const screens = await hydrateScreens(spec.screens, {
    baseDir: options.baseDir,
    defaultProvenance,
  });

  const spineSpec = spec.nodes ?? spec.graph?.nodes ?? [];
  if (!spineSpec.length) {
    throw new Error("layoutJourney requires at least one main-spine node");
  }

  const measuredSpine = spineSpec.map((node) => {
    const width = defaultWidthForNode(node, screens, defaultPlatform);
    const height = estimateNodeHeight(node, screens, width);
    return { node, width, height };
  });

  const maxSpineH = Math.max(...measuredSpine.map((m) => m.height));
  const spineCenterY = CANVAS_PAD_Y + Math.round(maxSpineH / 2);

  let cursorX = CANVAS_PAD_X;
  const placedSpine: Array<JourneyNode & { readonly nextLabel?: string | undefined }> = [];
  const spineById = new Map<string, PlacedItem>();

  for (const item of measuredSpine) {
    const x = item.node.x ?? cursorX;
    const y = item.node.y ?? Math.max(CANVAS_PAD_Y, spineCenterY - Math.round(item.height / 2));
    const placed: JourneyNode & { readonly nextLabel?: string | undefined } = {
      ...item.node,
      x,
      y,
      width: item.width,
    };
    placedSpine.push(placed);
    spineById.set(placed.id, { node: placed, width: item.width, height: item.height });
    cursorX = x + item.width + spineGap;
  }

  const rawMainEdges = spec.edges ?? spec.graph?.edges;
  const spineEdges: JourneyEdge[] = [];
  if (Array.isArray(rawMainEdges)) {
    for (const edge of rawMainEdges) {
      if (Array.isArray(edge.points) && edge.points.length >= 2) {
        spineEdges.push({ ...edge, points: edge.points });
        continue;
      }
      const from = spineById.get(edge.from);
      const to = spineById.get(edge.to);
      if (!from || !to) {
        throw new Error(`Edge references unknown node: ${edge.from} -> ${edge.to}`);
      }
      const x1 = from.node.x + from.width;
      const x2 = to.node.x;
      const y = spineCenterY;
      spineEdges.push({
        ...edge,
        points: [
          [x1, y],
          [x2, y],
        ],
        ...(edge.label && !edge.labelAt ? { labelAt: [Math.round((x1 + x2) / 2), y - 20] } : {}),
      });
    }
  } else {
    for (let i = 0; i < placedSpine.length - 1; i++) {
      const a = placedSpine[i]!;
      const b = placedSpine[i + 1]!;
      const x1 = a.x + (a.width ?? DEFAULT_DESKTOP_W);
      const x2 = b.x;
      const y = spineCenterY;
      const label = a.nextLabel;
      spineEdges.push({
        from: a.id,
        to: b.id,
        points: [
          [x1, y],
          [x2, y],
        ],
        ...(label ? { label, labelAt: [Math.round((x1 + x2) / 2), y - 20] as JourneyPoint } : {}),
      });
    }
  }

  const cleanSpineNodes: JourneyNode[] = placedSpine.map(({ nextLabel: _n, ...rest }) => rest);

  const spineBottom = Math.max(...placedSpine.map((n) => n.y + (spineById.get(n.id)?.height ?? 0)));
  const branchTopY = spineBottom + 116;
  const placedBranches: JourneyBranch[] = [];
  let minAllowedBoxX = CANVAS_PAD_X;
  const canvasMaxX =
    Math.max(...placedSpine.map((n) => n.x + (n.width ?? DEFAULT_DESKTOP_W))) + CANVAS_PAD_X;
  let canvasMaxY = spineBottom + CANVAS_PAD_Y;

  for (const branch of spec.branches ?? []) {
    const anchor = spineById.get(branch.from);
    if (!anchor) {
      throw new Error(`Branch ${branch.id} references unknown spine screen: ${branch.from}`);
    }

    const branchNodesSpec = branch.nodes ?? [];
    if (!branchNodesSpec.length) {
      throw new Error(`Branch ${branch.id} requires at least one node`);
    }
    const measured = branchNodesSpec.map((n) => {
      const width = defaultWidthForNode(n, screens, defaultPlatform);
      const height = estimateNodeHeight(n, screens, width);
      return { node: n, width, height };
    });

    const hasBranchLabels =
      branchNodesSpec.some((n) => Boolean(n.nextLabel)) ||
      (Array.isArray(branch.edges) && branch.edges.some((e) => Boolean(e.label)));
    const colGap = hasBranchLabels ? BRANCH_LABELED_COL_GAP : BRANCH_COL_GAP;

    const cols = Math.min(measured.length, branch.cols ?? options.maxBranchCols ?? 3);
    const colWidths = Array.from({ length: cols }, () => 0);
    const rows = Math.ceil(measured.length / cols);
    const rowHeights = Array.from({ length: rows }, () => 0);

    measured.forEach((m, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      colWidths[c] = Math.max(colWidths[c] ?? 0, m.width);
      rowHeights[r] = Math.max(rowHeights[r] ?? 0, m.height);
    });

    const innerW = colWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, cols - 1) * colGap;
    const innerH =
      rowHeights.reduce((sum, h) => sum + h, 0) + Math.max(0, rows - 1) * BRANCH_ROW_GAP;
    const boxW = innerW + BRANCH_PAD_X * 2;
    const boxH = innerH + BRANCH_PAD_TOP + BRANCH_PAD_BOTTOM;

    const desiredBoxX = Math.max(CANVAS_PAD_X, anchor.node.x - BRANCH_PAD_X);
    const boxX = Math.max(desiredBoxX, minAllowedBoxX);
    const boxY = branchTopY;
    minAllowedBoxX = boxX + boxW + BRANCH_SIBLING_GAP;

    const nodes: Array<JourneyNode & { readonly nextLabel?: string | undefined }> = [];
    const branchNodeById = new Map<string, PlacedItem>();
    measured.forEach((m, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      let nx = boxX + BRANCH_PAD_X;
      for (let i = 0; i < c; i++) nx += (colWidths[i] ?? 0) + colGap;
      let ny = boxY + BRANCH_PAD_TOP;
      for (let i = 0; i < r; i++) ny += (rowHeights[i] ?? 0) + BRANCH_ROW_GAP;
      const placed: JourneyNode & { readonly nextLabel?: string | undefined } = {
        ...m.node,
        x: m.node.x ?? nx,
        y: m.node.y ?? ny,
        width: m.width,
      };
      nodes.push(placed);
      branchNodeById.set(placed.id, { node: placed, width: m.width, height: m.height });
    });

    const bounds = branch.bounds ?? { x: boxX, y: boxY, width: boxW, height: boxH };
    const firstBranchNodeId = nodes[0]?.id;
    const edges: JourneyEdge[] = [];
    if (Array.isArray(branch.edges) && branch.edges.length > 0) {
      for (const edge of branch.edges) {
        if (Array.isArray(edge.points) && edge.points.length >= 2) {
          edges.push({ ...edge, points: edge.points });
          continue;
        }
        const fromSpine = spineById.get(edge.from);
        const from = branchNodeById.get(edge.from) ?? fromSpine;
        const to = branchNodeById.get(edge.to) ?? spineById.get(edge.to);
        if (!from || !to) {
          throw new Error(
            `Branch ${branch.id} edge references unknown node: ${edge.from} -> ${edge.to}`,
          );
        }
        const routed = routeBranchEdge(from, to, {
          isFromSpine: Boolean(fromSpine && !branchNodeById.has(edge.from)),
          isFirstBranchNode: edge.to === firstBranchNodeId,
          branchBoxY: bounds.y,
        });
        edges.push({
          ...edge,
          points: routed.points,
          ...(edge.label && !edge.labelAt ? { labelAt: routed.labelAt } : {}),
        });
      }
    } else if (nodes.length > 0) {
      const firstNode = nodes[0]!;
      const entry = routeBranchEdge(anchor, branchNodeById.get(firstNode.id)!, {
        isFromSpine: true,
        isFirstBranchNode: true,
        branchBoxY: bounds.y,
      });
      edges.push({ from: branch.from, to: firstNode.id, points: entry.points });
      for (let i = 0; i < nodes.length - 1; i++) {
        const a = nodes[i]!;
        const b = nodes[i + 1]!;
        const routed = routeBranchEdge(branchNodeById.get(a.id)!, branchNodeById.get(b.id)!);
        edges.push({
          from: a.id,
          to: b.id,
          points: routed.points,
          ...(a.nextLabel ? { label: a.nextLabel, labelAt: routed.labelAt } : {}),
        });
      }
    }

    const cleanBranchNodes: JourneyNode[] = nodes.map(({ nextLabel: _n, ...rest }) => rest);
    const { cols: _c, ...restBranch } = branch;
    placedBranches.push({
      ...restBranch,
      bounds,
      nodes: cleanBranchNodes,
      edges,
    });
  }

  if (placedBranches.length > 0) {
    canvasMaxY = spineBottom + 52 + CANVAS_PAD_Y;
  }

  return {
    schemaVersion: 2,
    id: spec.id,
    title: spec.title,
    ...(spec.subtitle !== undefined ? { subtitle: spec.subtitle } : {}),
    ...(spec.platform !== undefined ? { platform: spec.platform } : {}),
    ...(spec.install !== undefined ? { install: spec.install } : {}),
    ...(spec.repo !== undefined ? { repo: spec.repo } : {}),
    ...(spec.evidence !== undefined ? { evidence: spec.evidence } : {}),
    screens,
    graph: {
      width: spec.graph?.width ?? canvasMaxX,
      height: spec.graph?.height ?? canvasMaxY,
      nodes: cleanSpineNodes,
      edges: spineEdges,
    },
    ...(placedBranches.length ? { branches: placedBranches } : {}),
    ...(spec.nodeAliases ? { nodeAliases: spec.nodeAliases } : {}),
  };
}
