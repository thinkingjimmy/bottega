/**
 * [INPUT]: The isolated host's Base view port and structured query commands.
 * [OUTPUT]: A table-scoped data source without SQL, files, navigation or project APIs.
 * [POS]: Independent Base entry. The parent validates every request and owns personal views.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  BaseFrameCommand,
  BaseFrameInit,
  BasePage,
  BasePageCursor,
  BaseQuery,
  BaseRecordKey,
  PersonalBaseView,
} from "@t3tools/contracts/bottega";

export function createBaseDataSource() {
  const waiting = new Map<
    number,
    { resolve: (data: unknown) => void; reject: (code: string) => void }
  >();
  const native = (
    window as Window & { ReactNativeWebView?: { postMessage: (value: string) => void } }
  ).ReactNativeWebView;
  let next = 0;
  const invalidate = new Set<() => void>();
  const receive = (e: MessageEvent) => {
    if (!native && e.source !== window.parent) return;
    const data = e.data;
    if (data?.type === "base-view:refresh") {
      for (const callback of invalidate) callback();
      return;
    }
    if (data?.type !== "base-view:reply") return;
    const pending = waiting.get(data.id);
    if (!pending) return;
    waiting.delete(data.id);
    if (data.ok) pending.resolve(data.value);
    else pending.reject(data.code);
  };
  window.addEventListener("message", receive);
  const call = <T>(command: BaseFrameCommand) =>
    new Promise<T>((resolve, reject) => {
      const id = ++next;
      const timer = window.setTimeout(() => {
        waiting.delete(id);
        reject(new Error("Base did not respond."));
      }, 30_000);
      waiting.set(id, {
        resolve: (data) => {
          window.clearTimeout(timer);
          resolve(data as T);
        },
        reject: (code) => {
          window.clearTimeout(timer);
          reject(new Error("Base unavailable.", { cause: code }));
        },
      });
      const envelope = { id, type: "base-view:request", command };
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- The native WebView bridge accepts a single string.
      if (native) native.postMessage(JSON.stringify(envelope));
      else window.parent.postMessage(envelope, "*");
    });
  return {
    init: () => call<BaseFrameInit>({ op: "init" }),
    page: (query: BaseQuery, cursor?: BasePageCursor) =>
      call<BasePage>({ op: "page", query, ...(cursor ? { cursor } : {}) }),
    ask: (query: BaseQuery, records: readonly BaseRecordKey[]) =>
      call({ op: "ask", query, ...(records.length ? { records } : {}) }),
    save: (view: PersonalBaseView) => call<PersonalBaseView[]>({ op: "save", view }),
    remove: (id: string) => call<PersonalBaseView[]>({ op: "delete", id }),
    subscribe: (fn: () => void) => {
      invalidate.add(fn);
      return () => {
        invalidate.delete(fn);
      };
    },
  };
}
export type BaseDataSource = ReturnType<typeof createBaseDataSource>;
