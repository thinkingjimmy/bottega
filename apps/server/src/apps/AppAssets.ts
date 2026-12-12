/**
 * [INPUT]: AppRegistry, environment authentication, runtime assets, and an HTTP request.
 * [OUTPUT]: Authorized App and attachment reads, and renewable access for runtime files and published assets.
 * [POS]: Applies the sandbox and resource policy to every published App response.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- App assets are local files served through the HTTP boundary.
import * as NodeFSP from "node:fs/promises";
import {
  APP_ASSET_ROUTE_PREFIX,
  APP_FILE_ROUTE_PREFIX,
  APP_RUNTIME_VERSION,
  BOTTEGA_BASE_APP_ID,
  AppFileId,
  AppRef,
  AppRelativePath,
  AuthOrchestrationReadScope,
  ProjectId,
} from "@t3tools/contracts";
import { bottegaDesktopScheme } from "@t3tools/shared/bottega/brand";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Mime from "effect/http/Mime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import { ServerConfig } from "../config.ts";
import { requestUrl } from "../requestUrl.ts";
import { AppRegistry } from "./AppRegistry.ts";
import { mapAppError } from "./AppPaths.ts";
import { runtimeAsset, runtimeAssetVersion } from "./runtimeAssets.ts";

const runtimePrefix = `/api/app-runtime/${APP_RUNTIME_VERSION}`;
const isAppRef = Schema.is(AppRef);
const isFileId = Schema.is(AppFileId);
const isProjectId = Schema.is(ProjectId);
const isRelative = Schema.is(AppRelativePath);
const notFound = HttpServerResponse.text("Not Found", { status: 404 });
const unauthorized = HttpServerResponse.text("Unauthorized", {
  status: 401,
  headers: { "cache-control": "no-store" },
});

// no-transform stops proxies such as a Cloudflare tunnel from adding scripts that the App policy
// then blocks and the SDK reports as the App's own failure.
const resourceHeaders = {
  "access-control-allow-origin": "*",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store, no-transform",
};

export function appPolicy(
  origin: string,
  embedOrigin: string | undefined,
  builtIn: boolean,
  network: readonly string[] = [],
  downloads = false,
) {
  const ancestors = [
    "'self'",
    `${bottegaDesktopScheme(false)}://app`,
    `${bottegaDesktopScheme(true)}://app`,
  ];
  if (embedOrigin !== undefined && embedOrigin !== origin) ancestors.push(embedOrigin);
  const allowed = builtIn ? network : [];
  const connections = builtIn ? ["blob:", ...allowed] : ["'none'"];
  const images = ["data:", "blob:", `${origin}/api/`, ...allowed];
  return [
    downloads
      ? "sandbox allow-scripts allow-forms allow-downloads"
      : "sandbox allow-scripts allow-forms",
    "default-src 'none'",
    `script-src 'unsafe-inline' ${origin}/api/app-runtime/ ${origin}/api/apps/ https://esm.sh https://cdn.jsdelivr.net`,
    `style-src 'unsafe-inline' ${origin}/api/app-runtime/ ${origin}/api/apps/`,
    `img-src ${images.join(" ")}`,
    `font-src ${origin}/api/app-runtime/`,
    `connect-src ${connections.join(" ")}`,
    ...(builtIn ? ["worker-src blob:"] : []),
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${ancestors.join(" ")}`,
  ].join("; ");
}

// A file with no known version keeps a plain URL, which the runtime route never marks immutable.
const runtimeUrl = (staticDir: string | undefined, relative: string, mount?: string) =>
  runtimeAssetVersion(staticDir, relative).then(
    (version) =>
      `${runtimePrefix}/${mount ? mount + "/" : ""}${relative}${version ? `?v=${encodeURIComponent(version)}` : ""}`,
    () => `${runtimePrefix}/${mount ? mount + "/" : ""}${relative}`,
  );

export async function runtimeTags(staticDir: string | undefined, mount?: string) {
  const [tokens, sdk, ui] = await Promise.all(
    ["tokens.css", "sdk.js", "ui/web.js"].map((relative) => runtimeUrl(staticDir, relative, mount)),
  );
  return [
    `<link rel="stylesheet" href="${tokens}">`,
    `<script src="${sdk}"></script>`,
    `<script type="module" src="${ui}"></script>`,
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
        mount === undefined ? undefined : yield* registry.resolveAssetGrant(mount, true);
      if (mount === undefined) {
        if (!(yield* canReadAppAssets(auth, request))) return unauthorized;
      } else if (grant?.projectId !== projectId || grant?.appId !== appId) {
        return unauthorized;
      }
      const path = segments.join("/");
      if (!isRelative(path)) return notFound;
      const asset = yield* registry.file(ref, path, grant?.snapshotId);
      if (!asset) return notFound;
      if (grant?.assetsOnly && asset.isEntry) return unauthorized;
      const headers = {
        ...resourceHeaders,
        "content-security-policy": appPolicy(
          url.value.origin,
          grant?.embedOrigin,
          asset.builtIn,
          asset.manifest.network,
          appId === BOTTEGA_BASE_APP_ID,
        ),
      };
      if (asset.isEntry) {
        const { staticDir } = yield* ServerConfig;
        const runtimeMount =
          mount ??
          (yield* registry.get(ref)).entryUrl.split("/").find((segment) => segment.startsWith("~"));
        const [html, tags] = yield* Effect.tryPromise({
          try: () =>
            Promise.all([
              NodeFSP.readFile(asset.filename, "utf8"),
              runtimeTags(staticDir, runtimeMount),
            ]),
          catch: mapAppError,
        });
        return HttpServerResponse.text(injectRuntime(html, tags), {
          contentType: "text/html; charset=utf-8",
          headers,
        });
      }
      return yield* responseFile(asset.filename, headers);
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

const runtime = (
  registry: AppRegistry["Service"],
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
      if (mount === undefined) {
        if (!(yield* canReadAppAssets(auth, request))) return unauthorized;
      } else if (!(yield* registry.resolveAssetGrant(mount, true))) {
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
      const response = yield* responseFile(filename, {
        ...resourceHeaders,
        ...(staticDir
          ? { "cache-control": current ? "private, max-age=31536000, immutable" : "no-cache" }
          : {}),
        "content-security-policy": "default-src 'none'; sandbox",
      });
      return notModified(request, response)
        ? HttpServerResponse.empty({ status: 304, headers: response.headers })
        : response;
    }).pipe(Effect.orElseSucceed(() => notFound)),
    // The runtime path can carry the same `~grant` segment as the App routes.
    GRANT_URL_ROUTE_OPTIONS,
  );

const attachments = (
  registry: AppRegistry["Service"],
  auth: EnvironmentAuth.EnvironmentAuth["Service"],
) =>
  HttpRouter.add(
    "GET",
    `${APP_FILE_ROUTE_PREFIX}/*`,
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = requestUrl(request);
      if (Option.isNone(url)) return notFound;
      const [projectId, ...segments] = pathParts(url.value, APP_FILE_ROUTE_PREFIX);
      if (!isProjectId(projectId)) return notFound;
      const mount = segments[0]?.startsWith("~") ? segments.shift() : undefined;
      const grant = mount === undefined ? undefined : yield* registry.resolveAssetGrant(mount);
      if (mount === undefined) {
        if (!(yield* canReadAppAssets(auth, request))) return unauthorized;
      } else if (grant?.projectId !== projectId) {
        return unauthorized;
      }
      const [id] = segments;
      if (segments.length !== 1 || !isFileId(id)) return notFound;
      const filename = yield* registry.attachment(projectId, id, grant);
      if (!filename) return notFound;
      const type = Option.getOrElse(Mime.getType(filename), () => "application/octet-stream");
      const inline = /^(?:image|audio|video)\//.test(type);
      return yield* HttpServerResponse.file(filename, {
        headers: {
          ...resourceHeaders,
          "content-type": inline ? type : "application/octet-stream",
          "content-disposition": inline ? "inline" : `attachment; filename="${id}"`,
          "content-security-policy": "default-src 'none'; sandbox",
        },
      });
    }).pipe(Effect.orElseSucceed(() => notFound)),
    GRANT_URL_ROUTE_OPTIONS,
  );

export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const registry = yield* AppRegistry;
    const auth = yield* EnvironmentAuth.EnvironmentAuth;
    return Layer.mergeAll(
      published(registry, auth),
      runtime(registry, auth),
      attachments(registry, auth),
    );
  }),
);
