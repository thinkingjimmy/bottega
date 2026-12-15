/**
 * [INPUT]: Journey schema v2 and concise layout spec definitions (adapted from ui-journey-review, MIT).
 * [OUTPUT]: TypeScript types for single-theme and dual-theme UI Journey documents, specs, and build results.
 * [POS]: Shared type contract across the UI Review layout, validation, build, and service modules.
 * [PROTOCOL]: Update this header when making changes.
 */

export type JourneyTheme = "light" | "dark";
export type JourneyPlatform = "desktop-web" | "mobile";
export type JourneyNodeKind = "screen" | "decision" | "text";
export type JourneyEdgeTone = "neutral" | "error";
export type JourneyPoint = readonly [number, number];

export interface JourneyProvenance {
  readonly sourceRevision: string;
  readonly device: string;
  readonly runtime: string;
  readonly locale: string;
  readonly captureDate: string;
  readonly fixture: boolean;
  readonly theme: JourneyTheme;
  readonly capture?: string | undefined;
}

export type JourneyDefaultProvenance = Omit<JourneyProvenance, "theme">;

export interface JourneyVariant {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly sha256: string;
  readonly lqip?: number | undefined;
  readonly provenance: JourneyProvenance;
}

export interface JourneySpecVariant {
  readonly src: string;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly sha256?: string | undefined;
  readonly lqip?: number | undefined;
  readonly provenance?: Partial<JourneyProvenance> | undefined;
}

export interface JourneyScreenVariants {
  readonly light?: JourneyVariant | undefined;
  readonly dark?: JourneyVariant | undefined;
}

export interface JourneySpecScreenVariants {
  readonly light?: JourneySpecVariant | undefined;
  readonly dark?: JourneySpecVariant | undefined;
}

export interface JourneyScreen {
  readonly title: string;
  readonly platform?: JourneyPlatform | undefined;
  readonly historical?: boolean | undefined;
  readonly versionLabel?: string | undefined;
  readonly variants: JourneyScreenVariants;
}

export interface JourneySpecScreen {
  readonly title: string;
  readonly platform?: JourneyPlatform | undefined;
  readonly historical?: boolean | undefined;
  readonly versionLabel?: string | undefined;
  readonly variants: JourneySpecScreenVariants;
}

export interface JourneyNode {
  readonly id: string;
  readonly kind: JourneyNodeKind;
  readonly title: string;
  readonly state?: string | undefined;
  readonly screen?: string | undefined;
  readonly x: number;
  readonly y: number;
  readonly width?: number | undefined;
}

export interface JourneySpecNode {
  readonly id: string;
  readonly kind: JourneyNodeKind;
  readonly title: string;
  readonly state?: string | undefined;
  readonly screen?: string | undefined;
  readonly x?: number | undefined;
  readonly y?: number | undefined;
  readonly width?: number | undefined;
  readonly nextLabel?: string | undefined;
}

export interface JourneyEdge {
  readonly from: string;
  readonly to: string;
  readonly points: ReadonlyArray<JourneyPoint>;
  readonly tone?: JourneyEdgeTone | undefined;
  readonly label?: string | undefined;
  readonly labelAt?: JourneyPoint | undefined;
}

export interface JourneySpecEdge {
  readonly from: string;
  readonly to: string;
  readonly points?: ReadonlyArray<JourneyPoint> | undefined;
  readonly tone?: JourneyEdgeTone | undefined;
  readonly label?: string | undefined;
  readonly labelAt?: JourneyPoint | undefined;
}

export interface JourneyBranchBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface JourneyBranch {
  readonly id: string;
  readonly from: string;
  readonly title: string;
  readonly action: string;
  readonly hotspot?: readonly [number, number, number, number] | undefined;
  readonly bounds: JourneyBranchBounds;
  readonly nodes: ReadonlyArray<JourneyNode>;
  readonly edges: ReadonlyArray<JourneyEdge>;
}

export interface JourneySpecBranch {
  readonly id: string;
  readonly from: string;
  readonly title: string;
  readonly action: string;
  readonly cols?: number | undefined;
  readonly hotspot?: readonly [number, number, number, number] | undefined;
  readonly bounds?: JourneyBranchBounds | undefined;
  readonly nodes: ReadonlyArray<JourneySpecNode>;
  readonly edges?: ReadonlyArray<JourneySpecEdge> | undefined;
}

export interface JourneyEvidence {
  readonly scope?: string | undefined;
  readonly verified?: ReadonlyArray<string> | undefined;
  readonly unverified?: ReadonlyArray<string> | undefined;
  readonly limitations?: ReadonlyArray<string> | undefined;
}

export interface JourneyDocument {
  readonly $schema?: string | undefined;
  readonly schemaVersion: 2;
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly platform?: JourneyPlatform | undefined;
  readonly install?: string | undefined;
  readonly repo?: string | undefined;
  readonly evidence?: JourneyEvidence | undefined;
  readonly screens: Readonly<Record<string, JourneyScreen>>;
  readonly graph: {
    readonly width: number;
    readonly height: number;
    readonly nodes: ReadonlyArray<JourneyNode>;
    readonly edges: ReadonlyArray<JourneyEdge>;
  };
  readonly branches?: ReadonlyArray<JourneyBranch> | undefined;
  readonly nodeAliases?: Readonly<Record<string, string>> | undefined;
}

export interface JourneySpec {
  readonly $schema?: string | undefined;
  readonly schemaVersion?: 2 | undefined;
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly platform?: JourneyPlatform | undefined;
  readonly install?: string | undefined;
  readonly repo?: string | undefined;
  readonly evidence?: JourneyEvidence | undefined;
  readonly defaultProvenance?: Partial<JourneyDefaultProvenance> | undefined;
  readonly screens?: Readonly<Record<string, JourneySpecScreen>> | undefined;
  readonly nodes?: ReadonlyArray<JourneySpecNode> | undefined;
  readonly edges?: ReadonlyArray<JourneySpecEdge> | undefined;
  readonly graph?:
    | {
        readonly width?: number | undefined;
        readonly height?: number | undefined;
        readonly nodes?: ReadonlyArray<JourneySpecNode> | undefined;
        readonly edges?: ReadonlyArray<JourneySpecEdge> | undefined;
      }
    | undefined;
  readonly branches?: ReadonlyArray<JourneySpecBranch> | undefined;
  readonly nodeAliases?: Readonly<Record<string, string>> | undefined;
}

export interface JourneyValidationResult {
  readonly files: Map<string, string>;
  readonly themes: ReadonlyArray<JourneyTheme>;
  readonly defaultTheme: JourneyTheme;
}

export interface JourneyBuildManifest {
  readonly journey: string;
  readonly buildId: string;
  readonly inputSHA256: string;
  readonly frameworkSHA256: Readonly<Record<string, string>>;
  readonly screenshots: number;
  readonly themes: ReadonlyArray<JourneyTheme>;
  readonly files: Readonly<Record<string, string>>;
}

export interface JourneyBuildResult {
  readonly id: string;
  readonly outputDir: string;
  readonly indexPath: string;
  readonly screenshots: number;
  readonly themes: ReadonlyArray<JourneyTheme>;
  readonly defaultTheme: JourneyTheme;
  readonly manifest: JourneyBuildManifest;
}
