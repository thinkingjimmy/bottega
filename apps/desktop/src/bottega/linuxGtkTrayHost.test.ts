/**
 * [INPUT]: Pure test doubles for libxcb koffi bindings, command-line switches, and host environment.
 * [OUTPUT]: Unit tests for Linux X11 GTK/XEmbed tray host detection and its D-Bus fallback composition.
 * [POS]: Verifies that closing to the tray works on X11 desktops with legacy XEmbed trays without false positives on Wayland or tray-less X11.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as HostProcess from "@t3tools/shared/HostProcess";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  makeLinuxGtkTrayHostAvailable,
  withLinuxGtkTrayFallback,
  type LinuxGtkTrayKoffiModule,
} from "./linuxGtkTrayHost.ts";

interface FakeXcbState {
  readonly connectError: number;
  readonly screen: number;
  readonly atom: number;
  readonly owner: number;
  readonly connectCalls: string[];
  readonly atomQueries: string[];
  readonly onlyIfExistsArgs: number[];
  selectionOwnerCalls: number;
  readonly freedReplies: unknown[];
  disconnects: number;
}

function makeFakeXcbKoffi(input: {
  readonly connectError?: number;
  readonly screen?: number;
  readonly atom?: number;
  readonly owner?: number;
}): { readonly koffi: LinuxGtkTrayKoffiModule; readonly state: FakeXcbState } {
  const state: FakeXcbState = {
    connectError: input.connectError ?? 0,
    screen: input.screen ?? 0,
    atom: input.atom ?? 0,
    owner: input.owner ?? 0,
    connectCalls: [],
    atomQueries: [],
    onlyIfExistsArgs: [],
    selectionOwnerCalls: 0,
    freedReplies: [],
    disconnects: 0,
  };

  const makeAsync = <Args extends ReadonlyArray<unknown>, Result>(fn: (...args: Args) => Result) =>
    Object.assign(fn, {
      async: (...args: [...Args, (error: Error | null, result: Result) => void]) => {
        const callback = args.at(-1) as (error: Error | null, result: Result) => void;
        const callArgs = args.slice(0, -1) as unknown as Args;
        queueMicrotask(() => {
          try {
            callback(null, fn(...callArgs));
          } catch (error) {
            callback(error as Error, undefined as Result);
          }
        });
      },
    });

  const koffi = {
    struct: (fields: Record<string, string>) => ({ fields }),
    out: (type: unknown) => ({ out: type }),
    pointer: (type: unknown) => ({ pointer: type }),
    decode: (ptr: unknown) => ptr,
    load: (path: string | null) => {
      if (path === null) {
        return {
          func: (name: string) => {
            if (name === "free") {
              return (ptr: unknown) => {
                state.freedReplies.push(ptr);
              };
            }
            throw new Error(`Unexpected libc symbol: ${name}`);
          },
        };
      }
      if (path === "libxcb.so.1") {
        return {
          func: (name: string) => {
            switch (name) {
              case "xcb_connect":
                return makeAsync((display: string, screenOut: [number]) => {
                  state.connectCalls.push(display);
                  screenOut[0] = state.screen;
                  return { kind: "xcb_connection" };
                });
              case "xcb_connection_has_error":
                return () => state.connectError;
              case "xcb_disconnect":
                return () => {
                  state.disconnects += 1;
                };
              case "xcb_intern_atom":
                return makeAsync(
                  (_conn: unknown, onlyIfExists: number, _len: number, atomName: string) => {
                    state.onlyIfExistsArgs.push(onlyIfExists);
                    state.atomQueries.push(atomName);
                    return { sequence: 1 };
                  },
                );
              case "xcb_intern_atom_reply":
                return makeAsync(() => ({ atom: state.atom }));
              case "xcb_get_selection_owner":
                return makeAsync(() => {
                  state.selectionOwnerCalls += 1;
                  return { sequence: 2 };
                });
              case "xcb_get_selection_owner_reply":
                return makeAsync(() => ({ owner: state.owner }));
              default:
                throw new Error(`Unexpected libxcb symbol: ${name}`);
            }
          },
        };
      }
      throw new Error(`Unexpected library: ${path}`);
    },
  } as unknown as LinuxGtkTrayKoffiModule;

  return { koffi, state };
}

it.effect.each([
  {
    name: "StatusNotifierHost is registered over D-Bus",
    dbusAvailable: true,
    ozonePlatform: "x11",
    gtkVersion: "",
    env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" },
    x11Screen: 0,
    x11ConnectError: 0,
    x11Atom: 401,
    x11Owner: 0x2400001,
    expected: true,
    expectedConnects: [],
    expectedAtoms: [],
    expectedSelectionQueries: 0,
    expectedFreed: 0,
    expectedDisconnects: 0,
  },
  {
    name: "X11 desktop with legacy XEmbed tray and no StatusNotifierWatcher",
    dbusAvailable: false,
    ozonePlatform: "x11",
    gtkVersion: "",
    env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" },
    x11Screen: 0,
    x11ConnectError: 0,
    x11Atom: 401,
    x11Owner: 0x2400001,
    expected: true,
    expectedConnects: [":0"],
    expectedAtoms: ["_NET_SYSTEM_TRAY_S0"],
    expectedSelectionQueries: 1,
    expectedFreed: 2,
    expectedDisconnects: 1,
  },
  {
    name: "X11 secondary screen when StatusNotifierWatcher reports no SNI host",
    dbusAvailable: false,
    ozonePlatform: "x11",
    gtkVersion: "",
    env: { DISPLAY: ":0.1", XDG_SESSION_TYPE: "x11" },
    x11Screen: 1,
    x11ConnectError: 0,
    x11Atom: 402,
    x11Owner: 0x2400002,
    expected: true,
    expectedConnects: [":0.1"],
    expectedAtoms: ["_NET_SYSTEM_TRAY_S1"],
    expectedSelectionQueries: 1,
    expectedFreed: 2,
    expectedDisconnects: 1,
  },
  {
    name: "Wayland session forced onto XWayland via --ozone-platform=x11 with XEmbed tray",
    dbusAvailable: false,
    ozonePlatform: "x11",
    gtkVersion: "",
    env: { DISPLAY: ":0", XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" },
    x11Screen: 0,
    x11ConnectError: 0,
    x11Atom: 401,
    x11Owner: 0x2400001,
    expected: true,
    expectedConnects: [":0"],
    expectedAtoms: ["_NET_SYSTEM_TRAY_S0"],
    expectedSelectionQueries: 1,
    expectedFreed: 2,
    expectedDisconnects: 1,
  },
  {
    name: "X11 desktop with no _NET_SYSTEM_TRAY atom",
    dbusAvailable: false,
    ozonePlatform: "x11",
    gtkVersion: "",
    env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" },
    x11Screen: 0,
    x11ConnectError: 0,
    x11Atom: 0,
    x11Owner: 0,
    expected: false,
    expectedConnects: [":0"],
    expectedAtoms: ["_NET_SYSTEM_TRAY_S0"],
    expectedSelectionQueries: 0,
    expectedFreed: 1,
    expectedDisconnects: 1,
  },
  {
    name: "X11 desktop with unowned _NET_SYSTEM_TRAY selection",
    dbusAvailable: false,
    ozonePlatform: "x11",
    gtkVersion: "",
    env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" },
    x11Screen: 0,
    x11ConnectError: 0,
    x11Atom: 401,
    x11Owner: 0,
    expected: false,
    expectedConnects: [":0"],
    expectedAtoms: ["_NET_SYSTEM_TRAY_S0"],
    expectedSelectionQueries: 1,
    expectedFreed: 2,
    expectedDisconnects: 1,
  },
  {
    name: "X11 connection error still disconnects cleanly",
    dbusAvailable: false,
    ozonePlatform: "x11",
    gtkVersion: "",
    env: { DISPLAY: ":99", XDG_SESSION_TYPE: "x11" },
    x11Screen: 0,
    x11ConnectError: 1,
    x11Atom: 401,
    x11Owner: 0x2400001,
    expected: false,
    expectedConnects: [":99"],
    expectedAtoms: [],
    expectedSelectionQueries: 0,
    expectedFreed: 0,
    expectedDisconnects: 1,
  },
  {
    name: "native Wayland skips X11 probe even when XWayland DISPLAY is set",
    dbusAvailable: false,
    ozonePlatform: "wayland",
    gtkVersion: "",
    env: { DISPLAY: ":0", XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" },
    x11Screen: 0,
    x11ConnectError: 0,
    x11Atom: 401,
    x11Owner: 0x2400001,
    expected: false,
    expectedConnects: [],
    expectedAtoms: [],
    expectedSelectionQueries: 0,
    expectedFreed: 0,
    expectedDisconnects: 0,
  },
  {
    name: "unset ozone-platform falls back to XDG_SESSION_TYPE=wayland guard",
    dbusAvailable: false,
    ozonePlatform: "",
    gtkVersion: "",
    env: { DISPLAY: ":0", XDG_SESSION_TYPE: "wayland" },
    x11Screen: 0,
    x11ConnectError: 0,
    x11Atom: 401,
    x11Owner: 0x2400001,
    expected: false,
    expectedConnects: [],
    expectedAtoms: [],
    expectedSelectionQueries: 0,
    expectedFreed: 0,
    expectedDisconnects: 0,
  },
  {
    name: "GTK4 mode cannot use GtkStatusIcon",
    dbusAvailable: false,
    ozonePlatform: "x11",
    gtkVersion: "4",
    env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" },
    x11Screen: 0,
    x11ConnectError: 0,
    x11Atom: 401,
    x11Owner: 0x2400001,
    expected: false,
    expectedConnects: [],
    expectedAtoms: [],
    expectedSelectionQueries: 0,
    expectedFreed: 0,
    expectedDisconnects: 0,
  },
  {
    name: "missing DISPLAY skips X11 probe",
    dbusAvailable: false,
    ozonePlatform: "x11",
    gtkVersion: "",
    env: { XDG_SESSION_TYPE: "x11" },
    x11Screen: 0,
    x11ConnectError: 0,
    x11Atom: 401,
    x11Owner: 0x2400001,
    expected: false,
    expectedConnects: [],
    expectedAtoms: [],
    expectedSelectionQueries: 0,
    expectedFreed: 0,
    expectedDisconnects: 0,
  },
] as const)(
  "resolves Linux tray host availability: $name",
  ({
    dbusAvailable,
    ozonePlatform,
    gtkVersion,
    env,
    x11Screen,
    x11ConnectError,
    x11Atom,
    x11Owner,
    expected,
    expectedConnects,
    expectedAtoms,
    expectedSelectionQueries,
    expectedFreed,
    expectedDisconnects,
  }) =>
    Effect.gen(function* () {
      const { koffi, state } = makeFakeXcbKoffi({
        connectError: x11ConnectError,
        screen: x11Screen,
        atom: x11Atom,
        owner: x11Owner,
      });
      const gtkProbe = makeLinuxGtkTrayHostAvailable({
        readSwitch: (name) =>
          name === "ozone-platform" ? ozonePlatform : name === "gtk-version" ? gtkVersion : "",
        loadKoffi: () => Promise.resolve(koffi),
      });

      const available = yield* withLinuxGtkTrayFallback(
        Effect.succeed(dbusAvailable),
        gtkProbe,
      ).pipe(Effect.provideService(HostProcess.Environment, env));

      expect(available).toBe(expected);
      expect(state.connectCalls).toEqual(expectedConnects);
      expect(state.atomQueries).toEqual(expectedAtoms);
      expect(state.onlyIfExistsArgs).toEqual(expectedAtoms.map(() => 1));
      expect(state.selectionOwnerCalls).toBe(expectedSelectionQueries);
      expect(state.freedReplies).toHaveLength(expectedFreed);
      expect(state.disconnects).toBe(expectedDisconnects);
    }),
);

it.effect("returns false when libxcb cannot be loaded", () =>
  Effect.gen(function* () {
    const gtkProbe = makeLinuxGtkTrayHostAvailable({
      readSwitch: (name) => (name === "ozone-platform" ? "x11" : ""),
      loadKoffi: () => Promise.reject(new Error("libxcb.so.1 missing")),
    });
    const available = yield* gtkProbe.pipe(
      Effect.provideService(HostProcess.Environment, { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" }),
    );
    expect(available).toBe(false);
  }),
);
