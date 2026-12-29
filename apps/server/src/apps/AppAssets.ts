/**
 * [INPUT]: AppRegistry, environment authentication, runtime assets, shared media/range helpers, and an HTTP request.
 * [OUTPUT]: Authorized App and attachment GET/HEAD responses with media-src CSP, private grant-bounded caching, RFC 9110 Range, and sanitized ?download=1 delivery.
 * [POS]: Applies the sandbox and resource policy to every published App response.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- App assets are local files served through the HTTP boundary.
import * as NodeFSP from "node:fs/promises";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  APP_ASSET_ROUTE_PREFIX,
  APP_FILE_ROUTE_PREFIX,
  APP_INSTALLED_ASSET_ROUTE_PREFIX,
  APP_RUNTIME_VERSION,
  BOTTEGA_BASE_APP_ID,
  AppFileId,
  AppRef,
  AppRelativePath,
  InstalledAppId,
  InstalledAppSnapshotId,
  isStrictSandboxAppManifest,
} from "@t3tools/contracts/bottega";
import { bottegaDesktopScheme } from "@t3tools/shared/bottega/brand";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Mime from "effect/http/Mime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import { parseSingleByteRange } from "../bottega/byteRange.ts";
import { mediaMimeByFilename } from "../bottega/mediaSniff.ts";
import { ServerConfig } from "../config.ts";
import { requestUrl } from "../requestUrl.ts";
import { AppRegistry } from "./AppRegistry.ts";
import { appFile, mapAppError } from "./AppPaths.ts";
import { loadBuiltInApps } from "./builtIn/assets.ts";
import { BaseAccessService } from "../bottega/baseAccess/BaseAccessService.ts";
import { runtimeAsset, runtimeAssetVersion } from "./runtimeAssets.ts";
import { InstalledAppService } from "../bottega/installedApps/InstalledAppService.ts";

const runtimePrefix = `/api/app-runtime/${APP_RUNTIME_VERSION}`;
const isAppRef = Schema.is(AppRef);
const isFileId = Schema.is(AppFileId);
const isProjectId = Schema.is(ProjectId);
const isRelative = Schema.is(AppRelativePath);
const isInstalledAppId = Schema.is(InstalledAppId);
const isInstalledSnapshotId = Schema.is(InstalledAppSnapshotId);
const notFound = HttpServerResponse.text("Not Found", {
  status: 404,
});
const unauthorized = HttpServerResponse.text("Unauthorized", {
  status: 401,
  headers: { "cache-control": "no-store" },
});

const baseResourceHeaders = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

// no-transform stops proxies such as a Cloudflare tunnel from adding scripts into HTML documents
// that the App policy then blocks and the SDK reports as the App's own failure. Non-HTML assets
// omit no-transform so HttpMiddleware.compression can serve zstd/br/gzip over remote tunnels.
const entryResourceHeaders = {
  ...baseResourceHeaders,
  "cache-control": "no-store, no-transform",
};

const noStoreHeaders = {
  ...baseResourceHeaders,
  "cache-control": "no-store",
};

const CONTENT_HASHED_ASSET_PATTERN = /(?:^|\/)assets\/.+-[\w-]{8,}\.[^/]+$/;

function grantCacheControl(expiresAt: number, nowMs: number): string {
  const remainingSeconds = Math.floor((expiresAt - nowMs) / 1_000);
  return remainingSeconds > 0 ? `private, max-age=${remainingSeconds}, immutable` : "no-store";
}

export interface AppPolicyOptions {
  readonly ancestor?: string | undefined;
  /** Remove external script CDNs (`esm.sh`, `cdn.jsdelivr.net`) and confine static script/style origins. */
  readonly strictNoExternalScripts?: boolean | undefined;
  /** Optional same-origin path prefix (e.g. `/api/apps/<project>/<app>/`) for strict script/style confinement. */
  readonly assetPrefix?: string | undefined;
}

export function appPolicy(
  origin: string,
  embedOrigin: string | undefined,
  builtIn: boolean,
  network: readonly string[] = [],
  downloads = false,
  options?: AppPolicyOptions,
) {
  const ancestors = [
    "'self'",
    `${bottegaDesktopScheme(false)}://app`,
    `${bottegaDesktopScheme(true)}://app`,
  ];
  if (embedOrigin !== undefined && embedOrigin !== origin) ancestors.push(embedOrigin);
  const strict = !builtIn && options?.strictNoExternalScripts === true;
  const normalizedAssetPrefix =
    options?.assetPrefix && options.assetPrefix.startsWith("/")
      ? options.assetPrefix.endsWith("/")
        ? options.assetPrefix
        : `${options.assetPrefix}/`
      : "/api/apps/";
  const appAssetOrigin = `${origin}${strict ? normalizedAssetPrefix : "/api/apps/"}`;
  const allowed = builtIn ? network : [];
  const connections = builtIn ? ["blob:", ...allowed] : ["'none'"];
  const images = ["data:", "blob:", `${origin}/api/`, ...allowed];
  const scriptSources = strict
    ? ["'unsafe-inline'", `${origin}/api/app-runtime/`, appAssetOrigin]
    : [
        "'unsafe-inline'",
        `${origin}/api/app-runtime/`,
        `${origin}/api/apps/`,
        "https://esm.sh",
        "https://cdn.jsdelivr.net",
      ];
  return [
    downloads
      ? "sandbox allow-scripts allow-forms allow-downloads"
      : "sandbox allow-scripts allow-forms",
    "default-src 'none'",
    `script-src ${scriptSources.join(" ")}`,
    `style-src 'unsafe-inline' ${origin}/api/app-runtime/ ${appAssetOrigin}`,
    `img-src ${images.join(" ")}`,
    `media-src blob: ${origin}/api/`,
    `font-src ${origin}/api/app-runtime/`,
    `connect-src ${connections.join(" ")}`,
    ...(builtIn ? ["worker-src blob:"] : []),
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${options?.ancestor ?? ancestors.join(" ")}`,
  ].join("; ");
}

// A file with no known version keeps a plain URL, which the runtime route never marks immutable.
const runtimeUrl = (staticDir: string | undefined, relative: string, mount?: string) =>
  runtimeAssetVersion(staticDir, relative).then(
    (version) =>
      `${runtimePrefix}/${mount ? mount + "/" : ""}${relative}${version ? `?v=${encodeURIComponent(version)}` : ""}`,
    () => `${runtimePrefix}/${mount ? mount + "/" : ""}${relative}`,
  );

export async function runtimeTags(
  staticDir: string | undefined,
  mount?: string,
  options?: { readonly includeUi?: boolean },
) {
  const includeUi = options?.includeUi ?? true;
  const files = includeUi ? ["tokens.css", "sdk.js", "ui/web.js"] : ["tokens.css", "sdk.js"];
  const [tokens, sdk, ui] = await Promise.all(
    files.map((relative) => runtimeUrl(staticDir, relative, mount)),
  );
  return [
    `<link rel="stylesheet" href="${tokens}">`,
    `<script src="${sdk}"></script>`,
    ...(ui ? [`<script type="module" src="${ui}"></script>`] : []),
  ].join("\n");
}

export function injectRuntime(html: string, inject: string) {
  const head = /<head(?:\s[^>]*)?>/i.exec(html);
  const start = head
    ? head.index + head[0].length
    : (html.match(/^\s*(?:<!doctype[^>]*>\s*)?(?:<html(?:\s[^>]*)?>)?/i)?.[0].length ?? 0);
  const bootstrap = head ? inject : `<head>\n${inject}\n</head>`;
  return html.slice(0, start) + "\n" + bootstrap + "\n" + html.slice(start);
}

function pathParts(url: URL, prefix: string) {
  try {
    if (!url.pathname.startsWith(prefix + "/")) return [];
    return url.pathname
      .slice(prefix.length + 1)
      .split("/")
      .map(decodeURIComponent);
  } catch {
    return [];
  }
}

const responseFile = Effect.fn("AppAssets.responseFile")(function* (
  filename: string,
  headers: Record<string, string>,
) {
  const contentType = /\.(?:m?js)$/i.test(filename)
    ? "text/javascript"
    : Option.getOrElse(Mime.getType(filename), () => "application/octet-stream");
  return yield* HttpServerResponse.file(filename, {
    headers: { ...headers, "content-type": contentType },
  });
});

// bottega: An App grant is a path segment. Spans and request logs record the path as REDACTED,
// the same route option that http.ts gives the upstream signed URL routes.
const GRANT_URL_ROUTE_OPTIONS = { redactedParams: ["*"] };

// A grant URL alone never authenticates an HTTP request for a restricted App.
// Authenticate lazily so ordinary legacy signed assets retain their existing behavior.
const assetSession = (
  auth: EnvironmentAuth.EnvironmentAuth["Service"],
  request: HttpServerRequest.HttpServerRequest,
) =>
  request.headers["x-bottega-app-channel"]
    ? Effect.succeed("channel:" + request.headers["x-bottega-app-channel"])
    : Effect.suspend(() => auth.authenticateHttpRequest(request)).pipe(
        Effect.match({
          onFailure: () => undefined,
          onSuccess: (session) =>
            session.scopes.includes(AuthOrchestrationReadScope) ? session.sessionId : undefined,
        }),
      );

const canReadAppAssets = (
  auth: EnvironmentAuth.EnvironmentAuth["Service"],
  request: HttpServerRequest.HttpServerRequest,
) =>
  auth.authenticateHttpRequest(request).pipe(
    Effect.match({
      onFailure: () => false,
      onSuccess: (session) => session.scopes.includes(AuthOrchestrationReadScope),
    }),
  );

const published = (
  registry: AppRegistry["Service"],
  auth: EnvironmentAuth.EnvironmentAuth["Service"],
) =>
  HttpRouter.add(
    "GET",
    `${APP_ASSET_ROUTE_PREFIX}/*`,
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = requestUrl(request);
      if (Option.isNone(url)) return notFound;
      const [projectId, appId, ...segments] = pathParts(url.value, APP_ASSET_ROUTE_PREFIX);
      const ref = { projectId, appId };
      if (!isAppRef(ref)) return notFound;
      const mount = segments[0]?.startsWith("~") ? segments.shift() : undefined;
      const grant =
        mount === undefined
          ? undefined
          : yield* registry.resolveAssetGrant(mount, true, assetSession(auth, request));
      if (mount === undefined) {
        if (!(yield* canReadAppAssets(auth, request))) return unauthorized;
      } else if (grant?.projectId !== projectId || grant?.appId !== appId) {
        return unauthorized;
      }
      const path = segments.join("/");
      if (!isRelative(path)) return notFound;
      const asset = yield* registry.file(ref, path, grant?.snapshotId);
      if (!asset) return notFound;
      if ((asset.manifest.supportedClients || asset.manifest.projectFiles) && !grant?.restriction)
        return unauthorized;
      if (grant?.assetsOnly && asset.isEntry) return unauthorized;
      const strictSandbox = !asset.builtIn && isStrictSandboxAppManifest(asset.manifest);
      const appScopePrefix = `${APP_ASSET_ROUTE_PREFIX}/${encodeURIComponent(ref.projectId)}/${encodeURIComponent(ref.appId)}/`;
      const csp = appPolicy(
        url.value.origin,
        grant?.embedOrigin,
        asset.builtIn,
        asset.manifest.network,
        appId === BOTTEGA_BASE_APP_ID,
        {
          strictNoExternalScripts: strictSandbox,
          assetPrefix: appScopePrefix,
          ancestor: grant?.restriction?.ancestor,
        },
      );
      const { staticDir } = yield* ServerConfig;
      if (asset.isEntry) {
        const runtimeMount =
          mount ??
          (yield* registry.get(ref)).entryUrl.split("/").find((segment) => segment.startsWith("~"));
        const [html, tags] = yield* Effect.tryPromise({
          try: () =>
            Promise.all([
              NodeFSP.readFile(asset.filename, "utf8"),
              runtimeTags(staticDir, runtimeMount, {
                includeUi: appId !== BOTTEGA_BASE_APP_ID,
              }),
            ]),
          catch: mapAppError,
        });
        return HttpServerResponse.text(injectRuntime(html, tags), {
          contentType: "text/html; charset=utf-8",
          headers: {
            ...entryResourceHeaders,
            "content-security-policy": csp,
          },
        });
      }
      const isHtml = /\.html?$/i.test(asset.filename);
      if (isHtml) {
        return yield* responseFile(asset.filename, {
          ...entryResourceHeaders,
          "content-security-policy": csp,
        });
      }
      const immutableSnapshotAsset =
        grant !== undefined &&
        (!asset.builtIn || staticDir !== undefined || CONTENT_HASHED_ASSET_PATTERN.test(path));
      const cacheControl = grant?.restriction
        ? "no-store"
        : immutableSnapshotAsset
          ? grantCacheControl(grant.expiresAt, yield* Clock.currentTimeMillis)
          : "private, no-cache";
      const response = yield* responseFile(asset.filename, {
        ...baseResourceHeaders,
        "cache-control": cacheControl,
        "content-security-policy": csp,
      });
      return notModified(request, response)
        ? HttpServerResponse.empty({ status: 304, headers: response.headers })
        : response;
    }).pipe(Effect.orElseSucceed(() => notFound)),
    GRANT_URL_ROUTE_OPTIONS,
  );

const notModified = (
  request: HttpServerRequest.HttpServerRequest,
  response: HttpServerResponse.HttpServerResponse,
) => {
  const etag = response.headers.etag?.replace(/^W\//, "");
  return (
    etag !== undefined &&
    (request.headers["if-none-match"] ?? "")
      .split(",")
      .some((candidate) => candidate.trim().replace(/^W\//, "") === etag)
  );
};

const installed = (
  installedApps: InstalledAppService["Service"] | undefined,
  auth: EnvironmentAuth.EnvironmentAuth["Service"],
) =>
  HttpRouter.add(
    "GET",
    `${APP_INSTALLED_ASSET_ROUTE_PREFIX}/*`,
    Effect.gen(function* () {
      if (!installedApps) return notFound;
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = requestUrl(request);
      if (Option.isNone(url)) return notFound;
      const [installationId, snapshotId, ...segments] = pathParts(
        url.value,
        APP_INSTALLED_ASSET_ROUTE_PREFIX,
      );
      if (!isInstalledAppId(installationId) || !isInstalledSnapshotId(snapshotId)) return notFound;
      const mount = segments[0]?.startsWith("~") ? segments.shift() : undefined;
      const grant =
        mount === undefined
          ? undefined
          : yield* installedApps.resolveAssetGrant(mount, true, assetSession(auth, request));
      if (mount === undefined) {
        if (!(yield* canReadAppAssets(auth, request))) return unauthorized;
      } else if (grant?.installationId !== installationId || grant?.snapshotId !== snapshotId) {
        return unauthorized;
      }
      const path = segments.join("/");
      if (!isRelative(path)) return notFound;
      const asset = yield* installedApps.file(installationId, snapshotId, path, grant);
      if (!asset) return notFound;
      if ((asset.manifest.supportedClients || asset.manifest.projectFiles) && !grant?.restriction)
        return unauthorized;
      if (grant?.assetsOnly && asset.isEntry) return unauthorized;
      // Installed external Apps ALWAYS enforce strict no-CDN CSP scoped to the active snapshot prefix.
      const snapshotScopePrefix = `${APP_INSTALLED_ASSET_ROUTE_PREFIX}/${encodeURIComponent(installationId)}/${encodeURIComponent(snapshotId)}/`;
      const csp = appPolicy(url.value.origin, grant?.embedOrigin, false, [], false, {
        strictNoExternalScripts: true,
        ancestor: grant?.restriction?.ancestor,
        assetPrefix: snapshotScopePrefix,
      });
      const { staticDir } = yield* ServerConfig;
      if (asset.isEntry) {
        const runtimeMount =
          mount ??
          (yield* installedApps.get({ installationId })).entryUrl
            .split("/")
            .find((segment) => segment.startsWith("~"));
        const [html, tags] = yield* Effect.tryPromise({
          try: () =>
            Promise.all([
              NodeFSP.readFile(asset.filename, "utf8"),
              runtimeTags(staticDir, runtimeMount, { includeUi: true }),
            ]),
          catch: mapAppError,
        });
        return HttpServerResponse.text(injectRuntime(html, tags), {
          contentType: "text/html; charset=utf-8",
          headers: {
            ...entryResourceHeaders,
            "content-security-policy": csp,
          },
        });
      }
      if (/\.html?$/i.test(asset.filename)) {
        return yield* responseFile(asset.filename, {
          ...entryResourceHeaders,
          "content-security-policy": csp,
        });
      }
      const cacheControl = grant?.restriction
        ? "no-store"
        : grant !== undefined
          ? grantCacheControl(grant.expiresAt, yield* Clock.currentTimeMillis)
          : "private, no-cache";
      const response = yield* responseFile(asset.filename, {
        ...baseResourceHeaders,
        "cache-control": cacheControl,
        "content-security-policy": csp,
      });
      return notModified(request, response)
        ? HttpServerResponse.empty({ status: 304, headers: response.headers })
        : response;
    }).pipe(Effect.orElseSucceed(() => notFound)),
    GRANT_URL_ROUTE_OPTIONS,
  );

const baseView = (service: BaseAccessService["Service"]) =>
  HttpRouter.add(
    "GET",
    "/api/bottega/base-view/*",
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = requestUrl(request);
      if (Option.isNone(url)) return notFound;
      const [token, ...parts] = pathParts(url.value, "/api/bottega/base-view");
      if (!token?.startsWith("~base-")) return unauthorized;
      const grant = yield* service.mount(token);
      if (!grant) return unauthorized;
      const relative = parts.join("/");
      if (!isRelative(relative) || (relative !== "index.html" && !relative.startsWith("assets/")))
        return notFound;
      const { staticDir } = yield* ServerConfig;
      const base = (yield* Effect.tryPromise({
        try: () => loadBuiltInApps(staticDir),
        catch: mapAppError,
      })).apps.get(BOTTEGA_BASE_APP_ID);
      if (!base) return notFound;
      const file = yield* Effect.tryPromise({
        try: () => appFile(base.directory, relative),
        catch: mapAppError,
      });
      if (!file) return notFound;
      const headers = { ...noStoreHeaders, "access-control-allow-origin": "*" };
      if (relative !== "index.html") return yield* responseFile(file, headers);
      const tags = yield* Effect.tryPromise({
        try: () => runtimeUrl(staticDir, "tokens.css", token),
        catch: mapAppError,
      });
      const html = yield* Effect.tryPromise({
        try: () => NodeFSP.readFile(file, "utf8"),
        catch: mapAppError,
      });
      const csp = appPolicy(url.value.origin, grant.embedOrigin, false, [], false, {
        strictNoExternalScripts: true,
        assetPrefix: "/api/bottega/base-view/" + token + "/",
      });
      return HttpServerResponse.text(
        injectRuntime(html, `<link rel="stylesheet" href="${tags}" />`),
        {
          contentType: "text/html; charset=utf-8",
          headers: { ...entryResourceHeaders, "content-security-policy": csp },
        },
      );
    }),
    GRANT_URL_ROUTE_OPTIONS,
  );

const runtime = (
  base: BaseAccessService["Service"] | undefined,
  registry: AppRegistry["Service"],
  installedApps: InstalledAppService["Service"] | undefined,
  auth: EnvironmentAuth.EnvironmentAuth["Service"],
) =>
  HttpRouter.add(
    "GET",
    "/api/app-runtime/*",
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = requestUrl(request);
      if (Option.isNone(url)) return notFound;
      const segments = pathParts(url.value, runtimePrefix);
      const mount = segments[0]?.startsWith("~") ? segments.shift() : undefined;
      let grant: { readonly expiresAt: number; readonly restriction?: unknown } | undefined;
      if (mount !== undefined) {
        // Signed App grants include a signature separator. Base view tokens do not.
        if (mount.startsWith("~base-") && !mount.includes(".")) {
          if (segments.join("/") !== "tokens.css" || !base) return unauthorized;
          grant = yield* base.mount(mount);
        } else {
          grant = yield* registry.resolveAssetGrant(mount, true, assetSession(auth, request));
          if (!grant && installedApps) {
            grant = yield* installedApps.resolveAssetGrant(
              mount,
              true,
              assetSession(auth, request),
            );
          }
        }
      }
      if (mount === undefined) {
        if (!(yield* canReadAppAssets(auth, request))) return unauthorized;
      } else if (!grant) {
        return unauthorized;
      }
      const relative = segments.join("/");
      if (
        !isRelative(relative) ||
        !(relative === "sdk.js" || relative === "tokens.css" || relative.startsWith("ui/"))
      ) {
        return notFound;
      }
      const { staticDir } = yield* ServerConfig;
      const requested = url.value.searchParams.get("v");
      const { filename, current } = yield* Effect.tryPromise({
        try: async () => ({
          filename: await runtimeAsset(staticDir, relative),
          // ui/ files import each other without a query, so only the SDK and tokens can be pinned.
          current:
            staticDir !== undefined &&
            requested !== null &&
            !relative.startsWith("ui/") &&
            requested === (await runtimeAssetVersion(staticDir, relative)),
        }),
        catch: mapAppError,
      });
      if (!filename) return notFound;
      const runtimeCacheControl = grant?.restriction
        ? "no-store"
        : staticDir && current
          ? grant !== undefined
            ? grantCacheControl(grant.expiresAt, yield* Clock.currentTimeMillis)
            : "private, max-age=31536000, immutable"
          : "private, no-cache";
      const response = yield* responseFile(filename, {
        ...baseResourceHeaders,
        "cache-control": runtimeCacheControl,
        "content-security-policy": "default-src 'none'; sandbox",
      });
      return notModified(request, response)
        ? HttpServerResponse.empty({ status: 304, headers: response.headers })
        : response;
    }).pipe(Effect.orElseSucceed(() => notFound)),
    // The runtime path can carry the same `~grant` segment as the App routes.
    GRANT_URL_ROUTE_OPTIONS,
  );

const UTF8_ENCODER = new TextEncoder();

function sanitizeDownloadFilename(rawName: string | null, fallbackId: string): string {
  if (rawName === null) return fallbackId;
  const basename = rawName.toWellFormed().split(/[\\/]/).at(-1) ?? "";
  const cleaned = basename.replace(/\p{Cc}+/gu, "").trim();
  if (!cleaned || /^\.+$/.test(cleaned)) return fallbackId;
  if (UTF8_ENCODER.encode(cleaned).byteLength <= 255) return cleaned;

  const extMatch = /(\.[a-z0-9]{1,16})$/i.exec(cleaned);
  const ext = extMatch && extMatch.index > 0 ? extMatch[1]! : "";
  const stem = ext ? cleaned.slice(0, -ext.length) : cleaned;
  let remaining = 255 - UTF8_ENCODER.encode(ext).byteLength;
  let truncated = "";
  for (const ch of stem) {
    const bytes = UTF8_ENCODER.encode(ch).byteLength;
    if (bytes > remaining) break;
    truncated += ch;
    remaining -= bytes;
  }
  const safeStem = truncated.trim();
  if (!safeStem || /^\.+$/.test(safeStem)) return fallbackId;
  return `${safeStem}${ext}`;
}

function attachmentDownloadDisposition(filename: string): string {
  const asciiFallback = filename.replace(/["\\]|[^\u0020-\u007e]/g, "_");
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

const attachments = (
  registry: AppRegistry["Service"],
  auth: EnvironmentAuth.EnvironmentAuth["Service"],
) => {
  const handler = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const url = requestUrl(request);
    if (Option.isNone(url)) return notFound;
    const [projectId, ...segments] = pathParts(url.value, APP_FILE_ROUTE_PREFIX);
    if (!isProjectId(projectId)) return notFound;
    const mount = segments[0]?.startsWith("~") ? segments.shift() : undefined;
    const grant =
      mount === undefined
        ? undefined
        : yield* registry.resolveAssetGrant(mount, false, assetSession(auth, request));
    if (mount === undefined) {
      if (!(yield* canReadAppAssets(auth, request))) return unauthorized;
    } else if (grant?.projectId !== projectId) {
      return unauthorized;
    }
    const [id] = segments;
    if (segments.length !== 1 || !isFileId(id)) return notFound;
    const filename = yield* registry.attachment(projectId, id, grant);
    if (!filename) return notFound;
    const stat = yield* Effect.tryPromise({
      try: () => NodeFSP.stat(filename),
      catch: mapAppError,
    });
    if (!stat.isFile()) return notFound;
    const size = BigInt(stat.size);
    const download = url.value.searchParams.get("download") === "1";
    const detectedType =
      mediaMimeByFilename(filename) ??
      Option.getOrElse(Mime.getType(filename), () => "application/octet-stream");
    const inline = !download && /^(?:image|audio|video)\//.test(detectedType);
    const attachmentCacheControl =
      grant !== undefined && !grant.restriction && inline
        ? grantCacheControl(grant.expiresAt, yield* Clock.currentTimeMillis)
        : "no-store";
    const headers: Record<string, string> = {
      ...baseResourceHeaders,
      "cache-control": attachmentCacheControl,
      "accept-ranges": "bytes",
      "content-type": inline ? detectedType : "application/octet-stream",
      "content-disposition": download
        ? attachmentDownloadDisposition(
            sanitizeDownloadFilename(url.value.searchParams.get("name"), id),
          )
        : inline
          ? "inline"
          : `attachment; filename="${id}"`,
      "content-security-policy": "default-src 'none'; sandbox",
    };

    if (request.method === "HEAD") {
      return HttpServerResponse.stream(Stream.empty, {
        status: 200,
        headers: { ...headers, "content-length": String(size) },
      });
    }

    const rangeHeader = request.headers.range;
    if (rangeHeader && request.headers["if-range"] === undefined) {
      const range = parseSingleByteRange(rangeHeader, size);
      if (range?._tag === "Unsatisfiable") {
        return HttpServerResponse.empty({
          status: 416,
          headers: {
            ...noStoreHeaders,
            "accept-ranges": "bytes",
            "content-range": `bytes */${size}`,
            "content-security-policy": "default-src 'none'; sandbox",
          },
        });
      }
      if (range?._tag === "Range") {
        return yield* HttpServerResponse.file(filename, {
          status: 206,
          offset: range.offset,
          bytesToRead: range.bytesToRead,
          headers: { ...headers, "content-range": range.contentRange },
        });
      }
    }

    const response = yield* HttpServerResponse.file(filename, { status: 200, headers });
    return grant !== undefined && inline && notModified(request, response)
      ? HttpServerResponse.empty({ status: 304, headers: response.headers })
      : response;
  }).pipe(Effect.orElseSucceed(() => notFound));

  // Effect's HttpRouter dispatches HEAD requests to GET routes with request.method === "HEAD",
  // preserving GRANT_URL_ROUTE_OPTIONS redaction on both methods.
  return HttpRouter.add("GET", `${APP_FILE_ROUTE_PREFIX}/*`, handler, GRANT_URL_ROUTE_OPTIONS);
};

export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const registry = yield* AppRegistry;
    const installedApps = Option.getOrUndefined(yield* Effect.serviceOption(InstalledAppService));
    const auth = yield* EnvironmentAuth.EnvironmentAuth;
    const base = Option.getOrUndefined(yield* Effect.serviceOption(BaseAccessService));
    return Layer.mergeAll(
      base ? baseView(base) : Layer.empty,
      published(registry, auth),
      installed(installedApps, auth),
      runtime(base, registry, installedApps, auth),
      attachments(registry, auth),
    );
  }),
);
