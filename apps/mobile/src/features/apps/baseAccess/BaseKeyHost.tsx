/**
 * [INPUT]: Approved RPC calls, Keychain or Keystore, and an offline Web Crypto document.
 * [OUTPUT]: Identity-bound Base endpoints that can reconnect without retrying dispatched writes, and private view settings.
 * [POS]: Owns a local WebView that cannot navigate, display tables, load resources or run App code.
 * [PROTOCOL]: Update this header when making changes.
 */
import { runAppCommand } from "@t3tools/client-runtime/bottega/app-rpc";
import {
  BaseProblem,
  type BaseEndpoint,
  type DeviceStore,
} from "@t3tools/client-runtime/bottega/base-access";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { BaseAccessPacket, BaseClientCommand } from "@t3tools/contracts/bottega";
import { client } from "@t3tools/mobile-base";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import Storage from "expo-sqlite/kv-store";
import { useEffect, useRef, useState } from "react";
import { View, AppState } from "react-native";
import { syncRevocations } from "@t3tools/client-runtime/bottega/base-management";
import { useEnvironments } from "../../../state/environments";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { appAtomRegistry } from "../../../state/atom-registry";
import { environmentSession } from "../../../state/session";
import { mobileApps } from "../mobileApps";

type Request =
  | {
      host: EnvironmentId;
      op: "open";
      trusted: boolean;
      values: Record<string, string>;
      code?: string | undefined;
    }
  | {
      host: EnvironmentId;
      op: "call";
      command: BaseClientCommand;
      profile: string;
      fingerprint: string;
    };
type Response = {
  op: "result";
  id: number;
  error?: string;
  reopen?: true;
  value: unknown;
  values?: Record<string, string>;
};
const queued = new Map<
  number,
  { message: string; resolve: (value: Response) => void; reject: (reason: Error) => void }
>();
let send: ((data: string) => void) | undefined;
let start: (() => void) | undefined;
let next = 0;
const pending = new Map<EnvironmentId, Promise<BaseEndpoint>>();
const localOrigin = "https://base.localhost/";
const source = { html: client, baseUrl: localOrigin };
const offline = () => new BaseProblem({ code: "offline" });
const exchange = (req: Request) =>
  new Promise<Response>((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => {
      queued.delete(id);
      reject(offline());
    }, 35000);
    const message = JSON.stringify({ ...req, id });
    queued.set(id, {
      message,
      resolve: (response) => {
        clearTimeout(timer);
        resolve(response);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    if (send) send(message);
    else start?.();
  });

export function BaseKeyHost() {
  const [enabled, enable] = useState(false);
  const hosts = JSON.stringify(useEnvironments().environments.map((e) => e.environmentId));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Retry queued revocations while the app and its connection are active.
  useEffect(() => {
    const sync = () => {
      if (AppState.currentState !== "active") return;
      for (const host of JSON.parse(hosts) as string[])
        void syncRevocations(deviceViews, host, (id) =>
          mobileBaseClient(EnvironmentId.make(id)),
        ).catch(() => {});
    };
    sync();
    const interval = setInterval(sync, 60_000);
    const listener = AppState.addEventListener("change", sync);
    return () => {
      clearInterval(interval);
      listener.remove();
    };
  }, [hosts]);
  const [revision, recreate] = useState(0);
  const frame = useRef<WebView<object>>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Register the native key bridge for the lifetime of its WebView.
  useEffect(() => {
    start = () => enable(true);
    if (queued.size) start();
    return () => {
      send = undefined;
      start = undefined;
    };
  }, []);
  if (!enabled) return null;
  const post = (value: string) =>
    frame.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent("message",{data:JSON.parse(${JSON.stringify(value)})}));true;`,
    );
  const receive = ({ nativeEvent }: WebViewMessageEvent) => {
    let msg:
      | Response
      | { op: "ready" }
      | { op: "rpc"; id: number; host: string; packet: BaseAccessPacket };
    try {
      msg = JSON.parse(nativeEvent.data);
    } catch {
      return;
    }
    if (msg.op === "ready") {
      send = post;
      for (const call of queued.values()) post(call.message);
    } else if (msg.op === "rpc") {
      const { host, id, packet } = msg;
      const reply = (value?: BaseAccessPacket) =>
        post(JSON.stringify({ op: "response", id, packet: value }));
      void runAppCommand(appAtomRegistry, mobileApps.baseAccess, {
        environmentId: EnvironmentId.make(host),
        input: packet,
      }).then(reply, () => reply());
    } else if (msg.op === "result") {
      const call = queued.get(msg.id);
      queued.delete(msg.id);
      if (msg.error) call?.reject(new BaseProblem({ code: msg.error }));
      else call?.resolve(msg);
    }
  };
  const reset = () => {
    send = undefined;
    for (const call of queued.values()) call.reject(offline());
    queued.clear();
    recreate((v) => v + 1);
  };
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
    >
      <WebView<object>
        key={revision}
        originWhitelist={["*"]}
        ref={frame}
        source={source}
        javaScriptCanOpenWindowsAutomatically={false}
        allowFileAccess={false}
        onShouldStartLoadWithRequest={(req) => req.url === localOrigin || req.url === "about:blank"}
        onMessage={receive}
        onRenderProcessGone={reset}
        onContentProcessDidTerminate={reset}
        incognito
      />
    </View>
  );
}
export const deviceViews: DeviceStore = {
  read: (key) => Storage.getItem(key),
  write: (key, value) => Storage.setItem(key, value),
};
async function open(host: EnvironmentId, code?: string): Promise<BaseEndpoint> {
  const prepared = appAtomRegistry.get(environmentSession.preparedConnectionValueAtom(host));
  if (prepared._tag === "None") throw offline();
  const origin = new URL(prepared.value.httpBaseUrl);
  const trusted = origin.protocol === "https:" || isLocalLoopbackHost(origin.hostname);
  const key =
    "bottega.base." + (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, host));
  const cached = await SecureStore.getItemAsync(key);
  const reply = await exchange({
    op: "open",
    host,
    trusted,
    code,
    values: JSON.parse(cached ?? "{}"),
  });
  if (!reply.values) throw offline();
  const value = JSON.stringify(reply.values);
  if (value !== cached)
    await SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  const endpoint = reply.value as Omit<BaseEndpoint, "call">;
  return {
    ...endpoint,
    routes: [
      ...new Set([
        ...endpoint.routes,
        ...(isLocalLoopbackHost(origin.hostname) ? [] : [origin.origin]),
      ]),
    ].slice(0, 8),
    call: async <T,>(command: BaseClientCommand) => {
      const request: Request = {
        op: "call",
        host,
        command,
        profile: endpoint.profile,
        fingerprint: endpoint.identity.fingerprint,
      };
      let response = await exchange(request);
      // The port can confirm a missing endpoint only before dispatch. Never replay a lost reply.
      if (response.reopen) {
        await mobileBaseClient(host);
        response = await exchange(request);
        if (response.reopen) throw offline();
      }
      return response.value as T;
    },
  };
}
export function mobileBaseClient(id: EnvironmentId, code?: string) {
  const current = pending.get(id);
  if (current && !code) return current;
  const promise = open(id, code).finally(() => {
    if (pending.get(id) === promise) pending.delete(id);
  });
  pending.set(id, promise);
  return promise;
}
