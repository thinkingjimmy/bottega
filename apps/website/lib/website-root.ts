/**
 * [INPUT]: Uses node:fs, node:path, and node:url to locate the apps/website directory regardless of current working directory
 * [OUTPUT]: Exports websiteRoot() shared by build-time blog and changelog loaders
 * [POS]: Shared filesystem root resolver for apps/website static content and media
 * [PROTOCOL]: Update this header when making changes.
 */

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export function websiteRoot(): string {
  const cwd = process.cwd();
  if (existsSync(join(cwd, "content", "changelog.en.md"))) return cwd;
  const fromModule = join(dirname(fileURLToPath(import.meta.url)), "..");
  if (existsSync(join(fromModule, "content", "changelog.en.md"))) return fromModule;
  const nested = join(cwd, "apps", "website");
  if (existsSync(join(nested, "content", "changelog.en.md"))) return nested;
  return cwd;
}
