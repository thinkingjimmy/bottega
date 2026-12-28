/**
 * [INPUT]: The sandboxed App document, its original asset mount, and its authenticated Web or native host channel.
 * [OUTPUT]: window.bottega with normalized database requests, attachments, downloads, file access, resource renewal, context, and native Base exports.
 * [POS]: Standalone browser script injected before App code.
 * [PROTOCOL]: Update this header when making changes.
 */

(() => {
  "use strict";

  const version = "1";
  const documentUrl = new URL(window.location.href);
  const locationParams = documentUrl.searchParams;
  const assetMount = documentUrl.pathname.split("/").find((part) => part.startsWith("~"));
  const session = locationParams.get("bottega");
  const nativeTransport = locationParams.get("transport") === "webview";
  const parentOrigin = nativeTransport
    ? "*" // The WebView wrapper authenticates the source and session before forwarding.
    : (locationParams.get("parent") ?? new URL(document.currentScript.src).origin);
  const channel = new MessageChannel();
  const pending = new Map();
  const subscriptions = new Map();
  const listeners = new Map();
  const browserObserveListeners = new Set();
  const browserStateListeners = new Set();
  const sdkErrors = new WeakSet();
  const unsupportedBrowser = Object.freeze({
    view: "unsupported",
    observe: "unsupported",
    decorate: "unsupported",
  });
  let nextId = 0;
  let context;
  let latestBrowserState;
  let fileUrlPrefix;
  let accessExpiresAt;

  function normalizeBrowserCapabilities(raw) {
    if (!raw || typeof raw !== "object") return unsupportedBrowser;
    const valid = (value) =>
      value === "unsupported" || value === "prompt" || value === "denied" || value === "granted"
        ? value
        : "unsupported";
    return Object.freeze({
      view: valid(raw.view),
      observe: valid(raw.observe),
      decorate: valid(raw.decorate),
    });
  }

  function setAccess({ entryUrl, fileUrlPrefix: prefix, expiresAt }) {
    const resolvedExpiry =
      typeof expiresAt === "number" && Number.isFinite(expiresAt) ? expiresAt : undefined;
    const changed = fileUrlPrefix !== prefix || accessExpiresAt !== resolvedExpiry;
    fileUrlPrefix = prefix;
    accessExpiresAt = resolvedExpiry;
    if (changed) {
      for (const listener of listeners.get("fileaccesschange") ?? [])
        callListener(listener, undefined);
    }
    const current = new URL(window.location.href);
    const next = new URL(entryUrl);
    if (next.origin !== current.origin || next.pathname === current.pathname) return;
    next.search = current.search;
    next.hash = current.hash;
    try {
      window.history.replaceState(window.history.state, "", next);
    } catch {
      // File links still renew if the browser has already started a document navigation.
    }
  }

  class BottegaError extends Error {
    constructor(code, message, details) {
      super(message);
      this.name = "BottegaError";
      this.code = code;
      if (details !== undefined) this.details = details;
    }
  }

  function setTheme(theme) {
    context = Object.freeze({ ...context, theme });
    document.documentElement.dataset.theme = theme;
  }

  const scrubAssetGrant = (text) => text.replace(/~[\w-]+\.[\w-]+(?=\/)/g, "~[grant]");

  function describe(reason) {
    return reason instanceof Error
      ? {
          message: scrubAssetGrant(reason.message).slice(0, 2000),
          ...(reason.stack ? { stack: scrubAssetGrant(reason.stack).slice(0, 4000) } : {}),
        }
      : { message: scrubAssetGrant(String(reason)).slice(0, 2000) };
  }

  function report(kind, reason, call) {
    void ready
      .then(() =>
        send("app.error", {
          kind,
          ...describe(reason),
          ...(call ? { call } : {}),
          at: new Date().toISOString(),
        }),
      )
      .catch(() => {});
  }

  function errorOf(cause) {
    return cause instanceof BottegaError
      ? cause
      : new BottegaError("invalid_request", describe(cause).message);
  }

  function recordFailure(method, params, cause) {
    const error = errorOf(cause);
    if (!sdkErrors.has(error)) {
      sdkErrors.add(error);
      report("sdk", error, {
        method,
        code: error.code,
        ...(typeof params?.sql === "string" ? { sql: params.sql.slice(0, 8000) } : {}),
      });
    }
    return error;
  }

  function callListener(listener, value) {
    try {
      const result = listener(value);
      if (result && typeof result.then === "function") {
        void Promise.resolve(result).catch((reason) => {
          if (!sdkErrors.has(reason)) report("rejection", reason);
        });
      }
    } catch (reason) {
      report("exception", reason);
    }
  }

  channel.port1.onmessage = ({ data }) => {
    if (data?.bottega !== 1) return;
    if (data.type === "response") {
      const request = pending.get(data.id);
      if (!request) return;
      pending.delete(data.id);
      if (request.timer !== undefined) clearTimeout(request.timer);
      if (data.error) {
        request.reject(new BottegaError(data.error.code, data.error.message, data.error.details));
      } else {
        request.resolve(data.result);
      }
      return;
    }
    if (data.type !== "event") return;
    if (data.event === "app.probe") {
      channel.port1.postMessage({ bottega: 1, type: "event", event: "app.ready", payload: {} });
    } else if (data.event === "app.access") {
      setAccess(data.payload);
    } else if (data.event === "db.changed") {
      const { subscriptionId, tables, schemaChanged } = data.payload;
      const listener = subscriptions.get(subscriptionId);
      if (listener) callListener(listener, { tables, schemaChanged });
    } else if (data.event === "themechange") {
      setTheme(data.payload.theme);
      for (const listener of listeners.get("themechange") ?? []) {
        callListener(listener, data.payload.theme);
      }
    } else if (data.event === "browser.permissions") {
      const nextBrowser = normalizeBrowserCapabilities(data.payload);
      if (context) {
        context = Object.freeze({ ...context, browser: nextBrowser });
      }
      for (const listener of listeners.get("browserpermissionschange") ?? []) {
        callListener(listener, nextBrowser);
      }
    } else if (data.event === "browser.state") {
      latestBrowserState = data.payload;
      if (
        data.payload &&
        typeof data.payload === "object" &&
        data.payload.capabilities &&
        context
      ) {
        context = Object.freeze({
          ...context,
          browser: normalizeBrowserCapabilities(data.payload.capabilities),
        });
      }
      for (const listener of browserStateListeners) {
        callListener(listener, data.payload);
      }
    } else if (data.event === "browser.observe") {
      for (const listener of browserObserveListeners) {
        callListener(listener, data.payload);
      }
    } else {
      const { event, payload } = data;
      if (event === "navigate" && typeof payload === "string") {
        context = Object.freeze({ ...context, route: payload });
      } else if (event === "localechange" && typeof payload === "string") {
        context = Object.freeze({ ...context, locale: payload });
      } else if (event === "permissionschange" && typeof payload === "boolean") {
        context = Object.freeze({ ...context, canWrite: payload });
      } else if (event === "pinchange" && payload && typeof payload === "object") {
        context = Object.freeze({ ...context, pin: payload });
      } else if (event === "bottominsetchange" && typeof payload === "number") {
        context = Object.freeze({ ...context, bottomInset: payload });
      } else if (
        event === "headerinsetschange" &&
        payload &&
        typeof payload === "object" &&
        typeof payload.left === "number" &&
        typeof payload.right === "number"
      ) {
        context = Object.freeze({ ...context, headerInsets: payload });
      } else if (event === "capabilitieschange" && payload && typeof payload === "object") {
        currentCapabilities = { ...payload };
        ui = makeUi(currentCapabilities);
      } else if (
        event !== "agentdone" &&
        event !== "openmenu" &&
        event !== "back" &&
        event !== "dockaction" &&
        event !== "menuaction" &&
        event !== "searchcommand"
      ) {
        return;
      }
      for (const listener of listeners.get(event) ?? []) callListener(listener, payload);
    }
  };

  function nativeFileBytes(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
      reader.readAsDataURL(file);
    });
  }

  function send(method, params, transfer = []) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timeoutMs =
        method === "init" ? 12_000 : method === "ui.downloadAttachment" ? undefined : 125_000;
      const timer =
        timeoutMs === undefined
          ? undefined
          : setTimeout(() => {
              pending.delete(id);
              reject(new BottegaError("host_unavailable", "The App host did not respond."));
            }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      const message = { bottega: 1, type: "request", id, method, params };
      try {
        if (method === "init") {
          window.parent.postMessage({ ...message, session }, parentOrigin, [channel.port2]);
        } else {
          channel.port1.postMessage(message, { transfer });
        }
      } catch (cause) {
        if (timer !== undefined) clearTimeout(timer);
        pending.delete(id);
        reject(errorOf(cause));
      }
    });
  }

  function makeUi(capabilities) {
    return Object.freeze({
      routeChanged: (route) => request("ui.routeChanged", { route }),
      downloadAttachment: (input) => request("ui.downloadAttachment", input),
      ...(nativeTransport
        ? { shareCsv: (name, text) => request("ui.shareCsv", { name, text }) }
        : {}),
      ...(capabilities?.setHeader
        ? { setHeader: (header) => request("ui.setHeader", header) }
        : {}),
      ...(capabilities?.setDock ? { setDock: (dock) => request("ui.setDock", dock) } : {}),
      ...(capabilities?.setMenu ? { setMenu: (menu) => request("ui.setMenu", menu) } : {}),
      ...(capabilities?.setSearch ? { setSearch: (state) => request("ui.setSearch", state) } : {}),
      ...(capabilities?.togglePin ? { togglePin: () => request("ui.togglePin", {}) } : {}),
      ...(capabilities?.openInNewWindow
        ? { openInNewWindow: () => request("ui.openInNewWindow", {}) }
        : {}),
      ...(capabilities?.closeCard ? { closeCard: () => request("ui.closeCard", {}) } : {}),
      ...(capabilities?.openProjectFile
        ? { openProjectFile: (input) => request("ui.openProjectFile", input) }
        : {}),
      ...(capabilities?.searchProjectFiles
        ? {
            searchProjectFiles: (input) => request("ui.searchProjectFiles", input ?? { query: "" }),
          }
        : {}),
    });
  }
  let currentCapabilities = {};
  let ui = makeUi(currentCapabilities);

  const ready = send("init", { sdk: version, assetMount }).then(
    ({ entryUrl, fileUrlPrefix, expiresAt, capabilities, browser, ...initial }) => {
      setAccess({ entryUrl, fileUrlPrefix, expiresAt });
      currentCapabilities =
        capabilities && typeof capabilities === "object" ? { ...capabilities } : {};
      ui = makeUi(currentCapabilities);
      context = {
        route: "",
        canWrite: false,
        browser: normalizeBrowserCapabilities(browser),
        ...initial,
      };
      setTheme(initial.theme);
      return context;
    },
  );
  void ready.catch(() => {});

  async function request(method, params, transfer) {
    try {
      await ready;
      return await send(method, params, transfer);
    } catch (cause) {
      throw recordFailure(method, params, cause);
    }
  }

  function fileUrl(id) {
    if (!/^[0-9a-f]{64}\.[a-z0-9]{1,12}$/.test(id)) {
      throw recordFailure(
        "files.url",
        undefined,
        new BottegaError("invalid_request", "Invalid attachment ID."),
      );
    }
    if (!fileUrlPrefix) {
      throw recordFailure(
        "files.url",
        undefined,
        new BottegaError("host_unavailable", "Call init() before using files.url()."),
      );
    }
    return new URL(id, fileUrlPrefix).href;
  }

  window.addEventListener(
    "error",
    (event) => {
      if (event.error || event.message) {
        report("exception", event.error ?? event.message);
      } else if (event.target instanceof HTMLScriptElement && event.target.src) {
        const filename = new URL(event.target.src).pathname.split("/").at(-1) || "script";
        report("exception", `Could not load the App script ${filename}.`);
      }
    },
    true,
  );
  window.addEventListener("unhandledrejection", (event) => {
    if (!sdkErrors.has(event.reason)) report("rejection", event.reason);
  });
  const consoleError = console.error.bind(console);
  console.error = (...args) => {
    consoleError(...args);
    const error = args.find((arg) => arg instanceof Error);
    report("console", error ?? args.map((arg) => describe(arg).message).join(" "));
  };

  window.bottega = Object.freeze({
    version,
    get context() {
      return context;
    },
    init: () => ready.catch((cause) => Promise.reject(recordFailure("init", undefined, cause))),
    db: Object.freeze({
      query: (sql, params, page) =>
        request("db.query", { ...page, sql, ...(params === undefined ? {} : { params }) }),
      exec: (sql, params, options) =>
        request("db.exec", {
          ...options,
          sql,
          ...(params === undefined ? {} : { params }),
        }),
      transaction: (steps, options) =>
        request("db.transaction", {
          ...options,
          steps,
        }),
      updateRow: (input) => request("db.updateRow", input),
      migrate: (input) => request("db.migrate", input),
      migrationWarnings: (input) => request("db.migrationWarnings", input),
      tables: () => request("db.tables", {}),
      setTableVisibility: (table, hidden) =>
        request("db.setTableVisibility", typeof table === "string" ? { table, hidden } : table),
      getMetadata: () => request("db.getMetadata", {}),
      previewRetentionPolicy: (input) =>
        request("db.previewRetentionPolicy", { policy: input?.policy ?? input }),
      applyRetentionPolicy: (input) => request("db.applyRetentionPolicy", input),
      subscribe(tables, listener) {
        if (
          !Array.isArray(tables) ||
          !tables.every((table) => typeof table === "string") ||
          typeof listener !== "function"
        ) {
          throw recordFailure(
            "db.subscribe",
            undefined,
            new BottegaError("invalid_request", "Choose the tables and a subscription listener."),
          );
        }
        const subscriptionId = ++nextId;
        subscriptions.set(subscriptionId, listener);
        void request("db.subscribe", { subscriptionId, tables }).catch(() => {
          subscriptions.delete(subscriptionId);
        });
        return () => {
          if (subscriptions.delete(subscriptionId)) {
            void request("db.unsubscribe", { subscriptionId }).catch(() => {});
          }
        };
      },
    }),
    get ui() {
      return ui;
    },
    ai: Object.freeze({ call: (name, input) => request("ai.call", { name, input }) }),
    agent: Object.freeze({ run: (input) => request("agent.run", input) }),
    browser: Object.freeze({
      open: async () => {
        const state = await request("browser.open", {});
        latestBrowserState = state;
        return state;
      },
      observe(listener) {
        if (typeof listener !== "function") {
          throw recordFailure(
            "browser.observe",
            undefined,
            new BottegaError("invalid_request", "Provide a listener for browser observation."),
          );
        }
        const wasEmpty = browserObserveListeners.size === 0;
        browserObserveListeners.add(listener);
        if (wasEmpty) {
          void request("browser.observe.start", {}).catch(() => {});
        }
        return () => {
          if (browserObserveListeners.delete(listener) && browserObserveListeners.size === 0) {
            void request("browser.observe.stop", {}).catch(() => {});
          }
        };
      },
      onStateChange(listener) {
        if (typeof listener !== "function") {
          throw recordFailure(
            "browser.onStateChange",
            undefined,
            new BottegaError("invalid_request", "Provide a listener for browser state changes."),
          );
        }
        browserStateListeners.add(listener);
        if (latestBrowserState !== undefined) {
          const snapshot = latestBrowserState;
          void Promise.resolve().then(() => {
            if (browserStateListeners.has(listener)) callListener(listener, snapshot);
          });
        } else {
          void request("browser.getState", {})
            .then((state) => {
              latestBrowserState = state;
              if (browserStateListeners.has(listener)) callListener(listener, state);
            })
            .catch(() => {});
        }
        return () => {
          browserStateListeners.delete(listener);
        };
      },
      openDetail(path) {
        if (typeof path !== "string" || path.length === 0) {
          return Promise.reject(
            recordFailure(
              "browser.openDetail",
              undefined,
              new BottegaError("invalid_request", "Provide a detail path to open."),
            ),
          );
        }
        return request("browser.openDetail", { path });
      },
      closeDetail: () => request("browser.closeDetail", {}),
      close: () => request("browser.close", {}),
    }),
    assets: Object.freeze({
      async renew() {
        await request("assets.renew", {});
      },
    }),
    files: Object.freeze({
      url: fileUrl,
      get accessExpiresAt() {
        return accessExpiresAt;
      },
      async put(file, name) {
        try {
          if (
            !(file instanceof Blob) ||
            typeof name !== "string" ||
            !name.length ||
            name.length > 255
          ) {
            throw new BottegaError("invalid_request", "Choose a file and a name.");
          }
          if (file.size > 25 * 1024 * 1024) {
            throw new BottegaError("too_large", "The file exceeds 25 MB.");
          }
          const bytes = await (nativeTransport ? nativeFileBytes(file) : file.arrayBuffer());
          const { id, type, size } = await request(
            "files.put",
            { name, bytes },
            nativeTransport ? [] : [bytes],
          );
          return {
            id,
            url: fileUrl(id),
            ...(type === undefined ? {} : { type }),
            ...(size === undefined ? {} : { size }),
          };
        } catch (cause) {
          throw recordFailure("files.put", undefined, cause);
        }
      },
    }),
    on(event, listener) {
      if (
        ![
          "themechange",
          "navigate",
          "localechange",
          "permissionschange",
          "fileaccesschange",
          "agentdone",
          "openmenu",
          "back",
          "pinchange",
          "dockaction",
          "menuaction",
          "searchcommand",
          "bottominsetchange",
          "headerinsetschange",
          "capabilitieschange",
          "browserpermissionschange",
        ].includes(event) ||
        typeof listener !== "function"
      ) {
        throw recordFailure(
          "on",
          undefined,
          new BottegaError("invalid_request", "Choose an App event and a listener."),
        );
      }
      const group = listeners.get(event) ?? new Set();
      group.add(listener);
      listeners.set(event, group);
      return () => group.delete(listener);
    },
  });
})();
