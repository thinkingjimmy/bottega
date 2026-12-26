/**
 * [INPUT]: Electron command-line switches, host environment variables, and libxcb via koffi.
 * [OUTPUT]: Async X11 _NET_SYSTEM_TRAY_S<screen> selection-owner probe for Electron's GtkStatusIcon fallback.
 * [POS]: Supplements LinuxTrayHost's D-Bus StatusNotifierWatcher probe on X11 desktops that only provide a legacy XEmbed tray.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Electron from "electron";

const PROBE_TIMEOUT = "1 second";

export type LinuxGtkTrayKoffiModule = Pick<
  typeof import("koffi"),
  "decode" | "load" | "out" | "pointer" | "struct"
>;

type AsyncCallback<T> = (error: Error | null, result: T) => void;

interface XcbCookie {
  readonly sequence: number;
}

interface XcbInternAtomReply {
  readonly atom: number;
}

interface XcbGetSelectionOwnerReply {
  readonly owner: number;
}

interface XcbTrayBindings {
  readonly connect: (
    display: string,
    screenOut: [number],
    callback: AsyncCallback<unknown>,
  ) => void;
  readonly connectionHasError: (connection: unknown) => number;
  readonly disconnect: (connection: unknown) => void;
  readonly internAtom: (
    connection: unknown,
    onlyIfExists: number,
    nameLength: number,
    name: string,
    callback: AsyncCallback<XcbCookie>,
  ) => void;
  readonly internAtomReply: (
    connection: unknown,
    cookie: XcbCookie,
    errorOut: null,
    callback: AsyncCallback<unknown>,
  ) => void;
  readonly getSelectionOwner: (
    connection: unknown,
    selection: number,
    callback: AsyncCallback<XcbCookie>,
  ) => void;
  readonly getSelectionOwnerReply: (
    connection: unknown,
    cookie: XcbCookie,
    errorOut: null,
    callback: AsyncCallback<unknown>,
  ) => void;
  readonly decodeInternAtomReply: (pointer: unknown) => XcbInternAtomReply;
  readonly decodeSelectionOwnerReply: (pointer: unknown) => XcbGetSelectionOwnerReply;
  readonly free: (pointer: unknown) => void;
}

function callAsync<T>(invoke: (callback: AsyncCallback<T>) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    invoke((error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

/**
 * Electron's StatusIconGtk uses GTK3 GtkStatusIcon, which creates an X11 GtkTrayIcon only when
 * GDK runs on an X11 display (GtkUiPlatformX11). Native Wayland sessions run GDK on Wayland even
 * when XWayland exposes DISPLAY, and GTK4 removed GtkStatusIcon.
 */
function canUseGtkX11Tray(input: {
  readonly ozonePlatform: string;
  readonly gtkVersion: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}): boolean {
  const display = input.env.DISPLAY?.trim() ?? "";
  if (display.length === 0) return false;
  if (input.gtkVersion.trim() === "4") return false;
  const ozonePlatform = input.ozonePlatform.trim().toLowerCase();
  if (ozonePlatform.length > 0) {
    return ozonePlatform === "x11";
  }
  return input.env.XDG_SESSION_TYPE?.trim().toLowerCase() !== "wayland";
}

function makeXcbTrayBindings(
  loadKoffi: () => Promise<LinuxGtkTrayKoffiModule> = () => import("koffi"),
): () => Promise<XcbTrayBindings | null> {
  let cached: Promise<XcbTrayBindings | null> | undefined;
  return () =>
    (cached ??= loadKoffi()
      .then((koffi): XcbTrayBindings => {
        const libxcb = koffi.load("libxcb.so.1");
        // Resolve free() through RTLD_DEFAULT so it matches the allocator libxcb used on glibc and musl.
        const self = koffi.load(null);
        const XcbCookieType = koffi.struct({ sequence: "uint32_t" });
        const XcbInternAtomReplyType = koffi.struct({
          response_type: "uint8_t",
          pad0: "uint8_t",
          sequence: "uint16_t",
          length: "uint32_t",
          atom: "uint32_t",
        });
        const XcbGetSelectionOwnerReplyType = koffi.struct({
          response_type: "uint8_t",
          pad0: "uint8_t",
          sequence: "uint16_t",
          length: "uint32_t",
          owner: "uint32_t",
        });

        const xcbConnect = libxcb.func("xcb_connect", "void *", [
          "str",
          koffi.out(koffi.pointer("int")),
        ]);
        const xcbConnectionHasError = libxcb.func("xcb_connection_has_error", "int", [
          "void *",
        ]) as XcbTrayBindings["connectionHasError"];
        const xcbDisconnect = libxcb.func("xcb_disconnect", "void", [
          "void *",
        ]) as XcbTrayBindings["disconnect"];
        const xcbInternAtom = libxcb.func("xcb_intern_atom", XcbCookieType, [
          "void *",
          "uint8_t",
          "uint16_t",
          "str",
        ]);
        const xcbInternAtomReply = libxcb.func("xcb_intern_atom_reply", "void *", [
          "void *",
          XcbCookieType,
          "void *",
        ]);
        const xcbGetSelectionOwner = libxcb.func("xcb_get_selection_owner", XcbCookieType, [
          "void *",
          "uint32_t",
        ]);
        const xcbGetSelectionOwnerReply = libxcb.func("xcb_get_selection_owner_reply", "void *", [
          "void *",
          XcbCookieType,
          "void *",
        ]);
        const free = self.func("free", "void", ["void *"]) as XcbTrayBindings["free"];

        return {
          connect: (display, screenOut, callback) => xcbConnect.async(display, screenOut, callback),
          connectionHasError: xcbConnectionHasError,
          disconnect: xcbDisconnect,
          internAtom: (connection, onlyIfExists, nameLength, name, callback) =>
            xcbInternAtom.async(connection, onlyIfExists, nameLength, name, callback),
          internAtomReply: (connection, cookie, errorOut, callback) =>
            xcbInternAtomReply.async(connection, cookie, errorOut, callback),
          getSelectionOwner: (connection, selection, callback) =>
            xcbGetSelectionOwner.async(connection, selection, callback),
          getSelectionOwnerReply: (connection, cookie, errorOut, callback) =>
            xcbGetSelectionOwnerReply.async(connection, cookie, errorOut, callback),
          decodeInternAtomReply: (pointer) =>
            koffi.decode(pointer, XcbInternAtomReplyType) as XcbInternAtomReply,
          decodeSelectionOwnerReply: (pointer) =>
            koffi.decode(pointer, XcbGetSelectionOwnerReplyType) as XcbGetSelectionOwnerReply,
          free,
        };
      })
      .catch(() => null));
}

function createX11TraySelectionChecker(
  loadKoffi: () => Promise<LinuxGtkTrayKoffiModule> = () => import("koffi"),
): (display: string) => Promise<boolean> {
  const loadBindings = makeXcbTrayBindings(loadKoffi);
  // Effect.timeout can stop waiting, but it cannot cancel an in-flight libxcb call.
  const pendingByDisplay = new Map<string, Promise<boolean>>();

  const probe = async (display: string): Promise<boolean> => {
    const bindings = await loadBindings();
    if (bindings === null) return false;

    const screenOut: [number] = [0];
    const connection = await callAsync<unknown>((callback) =>
      bindings.connect(display, screenOut, callback),
    );
    if (!connection) return false;

    try {
      if (bindings.connectionHasError(connection) !== 0) return false;
      const screen = screenOut[0];
      if (!Number.isInteger(screen) || screen < 0) return false;

      const atomName = `_NET_SYSTEM_TRAY_S${screen}`;
      const atomCookie = await callAsync<XcbCookie>((callback) =>
        bindings.internAtom(connection, 1, atomName.length, atomName, callback),
      );
      const atomReply = await callAsync<unknown>((callback) =>
        bindings.internAtomReply(connection, atomCookie, null, callback),
      );
      if (!atomReply) return false;

      let atom: number;
      try {
        atom = bindings.decodeInternAtomReply(atomReply).atom;
      } finally {
        bindings.free(atomReply);
      }
      if (atom === 0) return false;

      const ownerCookie = await callAsync<XcbCookie>((callback) =>
        bindings.getSelectionOwner(connection, atom, callback),
      );
      const ownerReply = await callAsync<unknown>((callback) =>
        bindings.getSelectionOwnerReply(connection, ownerCookie, null, callback),
      );
      if (!ownerReply) return false;

      let owner: number;
      try {
        owner = bindings.decodeSelectionOwnerReply(ownerReply).owner;
      } finally {
        bindings.free(ownerReply);
      }
      return owner !== 0;
    } finally {
      bindings.disconnect(connection);
    }
  };

  return (display) => {
    const existing = pendingByDisplay.get(display);
    if (existing !== undefined) return existing;
    const next = probe(display)
      .catch(() => false)
      .finally(() => {
        if (pendingByDisplay.get(display) === next) {
          pendingByDisplay.delete(display);
        }
      });
    pendingByDisplay.set(display, next);
    return next;
  };
}

const readElectronSwitch = (name: string): string =>
  Electron.app?.commandLine?.getSwitchValue?.(name) ?? "";

/**
 * Probes whether Electron's legacy X11 GtkStatusIcon fallback has an active XEmbed tray manager
 * (`_NET_SYSTEM_TRAY_S<screen>`) right now.
 */
export function makeLinuxGtkTrayHostAvailable(options?: {
  readonly readSwitch?: (name: string) => string;
  readonly loadKoffi?: () => Promise<LinuxGtkTrayKoffiModule>;
}): Effect.Effect<boolean> {
  const readSwitch = options?.readSwitch ?? readElectronSwitch;
  const checkX11TraySelection = createX11TraySelectionChecker(options?.loadKoffi);
  return Effect.gen(function* () {
    const env = yield* HostProcess.Environment;
    if (
      !canUseGtkX11Tray({
        ozonePlatform: readSwitch("ozone-platform"),
        gtkVersion: readSwitch("gtk-version"),
        env,
      })
    ) {
      return false;
    }
    const display = env.DISPLAY?.trim();
    if (!display) return false;
    return yield* Effect.tryPromise({
      try: () => checkX11TraySelection(display),
      catch: () => null,
    });
  }).pipe(
    Effect.timeout(PROBE_TIMEOUT),
    Effect.orElseSucceed(() => false),
  );
}

const linuxGtkTrayHostAvailable = makeLinuxGtkTrayHostAvailable();

/**
 * Falls back to checking legacy X11/XEmbed tray hosts when no D-Bus StatusNotifierHost is active.
 */
export function withLinuxGtkTrayFallback(
  statusNotifierHostAvailable: Effect.Effect<boolean>,
  gtkTrayHostAvailable: Effect.Effect<boolean> = linuxGtkTrayHostAvailable,
): Effect.Effect<boolean> {
  return statusNotifierHostAvailable.pipe(
    Effect.flatMap((available) => (available ? Effect.succeed(true) : gtkTrayHostAvailable)),
  );
}
