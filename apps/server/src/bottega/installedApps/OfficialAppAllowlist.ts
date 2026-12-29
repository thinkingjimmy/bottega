/**
 * [INPUT]: Official App definitions and repository metadata for the desktop preview.
 * [OUTPUT]: Official App repository paths, stored repository IDs, and capability bounds by package.
 * [POS]: Defines where the host can download an App and the access its bundle can request.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectWriteLimit } from "@t3tools/contracts/bottega";
import { WRITE_APP_SOURCE, X_APP_SOURCE } from "@t3tools/shared/bottega/appInstallLinks";

export interface OfficialAppAllowlistEntry {
  /** Omitted by legacy independent datasets. Project packages never acquire a Space. */
  readonly project?: {
    readonly ownerSource: string;
    readonly tables: readonly ProjectTable[];
    readonly writeLimits?: readonly ProjectWriteLimit[];
    readonly recordPaths?: { readonly directory: string; readonly extension: string };
    readonly functions: readonly string[];
  };
  readonly packageId: string;
  readonly displayName: string;
  readonly description: string;
  readonly icon: string;
  /** Replace this placeholder in releases that predate the catalog artwork. */
  readonly placeholderIcon?: string;
  readonly publisher: string;
  readonly repo: string;
  /** Local metadata for installation records. Public downloads do not report repository IDs. */
  readonly repoId: number | null;
  readonly allowedBrowserOrigin: string | null;
  readonly allowedObservePaths: readonly string[];
  readonly allowedThumbnailOrigin?: string;
  readonly maxArchiveBytes: number;
  readonly maxUncompressedBytes: number;
  readonly maxFiles: number;
  readonly minClientVersionFallback: string;
  readonly defaultDatasetName: string;
  readonly defaultDatasetDescription: string;
}

export interface ProjectTable {
  readonly name: string;
  readonly columns: readonly {
    readonly name: string;
    readonly type: "TEXT" | "REAL" | "INTEGER";
    readonly nullable: boolean;
  }[];
  readonly primaryKey: string;
}
function table(name: string, primaryKey: string, fields: string): ProjectTable {
  return {
    name,
    primaryKey,
    columns: [primaryKey, ...fields.split(" ")].map((field) => {
      const [column, type] = field.split(":");
      return {
        name: column!.replace(/\?$/u, ""),
        nullable: column!.endsWith("?"),
        type: type === "INTEGER" || type === "REAL" ? type : "TEXT",
      };
    }),
  };
}

export const WRITE_APP_ENTRY: OfficialAppAllowlistEntry = {
  ...WRITE_APP_SOURCE,
  displayName: "撰写",
  description: "Write and review lessons in a project.",
  icon: "notebook-pen",
  publisher: "Bottega Official (thinkingjimmy)",
  repoId: 1515219893,
  allowedBrowserOrigin: null,
  allowedObservePaths: [],
  maxArchiveBytes: 5 * 1024 * 1024,
  maxUncompressedBytes: 16 * 1024 * 1024,
  maxFiles: 128,
  minClientVersionFallback: "0.1.0",
  defaultDatasetName: "",
  defaultDatasetDescription: "",
  project: {
    ownerSource: "github:thinkingjimmy/bottega-write:zhuanxie",
    writeLimits: [
      {
        operation: "writeText",
        directory: "content/zh",
        direct: false,
        extensions: [".mdx"],
        maxBytes: 1024 * 1024,
      },
      {
        operation: "createBlob",
        directory: "public/images/websites",
        direct: true,
        extensions: [".png", ".jpg", ".jpeg", ".webp", ".gif"],
        maxBytes: 6 * 1024 * 1024,
      },
    ],
    recordPaths: { directory: "content/zh", extension: ".mdx" },
    functions: ["proofread", "internal_links", "optimize", "expand"],
    tables: [
      table("zhuanxie_drafts", "lesson_path", "base_revision text eol draft_rev updated_at"),
      table(
        "zhuanxie_reviews",
        "request_id",
        "lesson_path base_revision task_kind selection_hash input_hash fn_version status thread_id? payload_json updated_at",
      ),
      table(
        "zhuanxie_prefs",
        "profile_key",
        "last_lesson? split_ratio:REAL nav_open:INTEGER rail_open:INTEGER",
      ),
      table(
        "zhuanxie_lesson_index",
        "lesson_path",
        "file_size:INTEGER mtime_ms:REAL revision index_version:INTEGER title description reading_minutes:INTEGER body_terms meta_terms",
      ),
    ],
  },
};

export const DEFAULT_OFFICIAL_APP_ALLOWLIST: readonly OfficialAppAllowlistEntry[] = [
  {
    ...X_APP_SOURCE,
    displayName: "X",
    description: "Browse X with searchable local reading history.",
    icon: "brand-x",
    placeholderIcon: "globe",
    publisher: "Bottega Official (thinkingjimmy)",
    repoId: 1513544478,
    allowedBrowserOrigin: "https://x.com",
    allowedObservePaths: ["/home"],
    allowedThumbnailOrigin: "https://pbs.twimg.com",
    maxArchiveBytes: 5 * 1024 * 1024,
    maxUncompressedBytes: 16 * 1024 * 1024,
    maxFiles: 128,
    minClientVersionFallback: "0.1.0",
    defaultDatasetName: "X Reading History",
    defaultDatasetDescription: "Locally recorded X posts and reading history.",
  },
  WRITE_APP_ENTRY,
];

export function findOfficialAppAllowlistEntry(
  packageId: string,
  allowlist: readonly OfficialAppAllowlistEntry[] = DEFAULT_OFFICIAL_APP_ALLOWLIST,
): OfficialAppAllowlistEntry | undefined {
  return allowlist.find((entry) => entry.packageId === packageId);
}
