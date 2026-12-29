/**
 * [INPUT]: The bundled Base stylesheet and the local native document bridge.
 * [OUTPUT]: The table and chart surface in a self-contained native document.
 * [POS]: Separate from the project App entry and its injected App SDK.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createRoot } from "react-dom/client";
import { startBaseView } from "./ui/IndependentBase";
import "./base.css";
const host = (window as Window & { ReactNativeWebView?: { postMessage: (value: string) => void } })
  .ReactNativeWebView;
void startBaseView(createRoot(document.getElementById("root")!)).then(
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- The native WebView bridge accepts a single string.
  () => host?.postMessage(JSON.stringify({ type: "base-view:ready" })),
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- The native WebView bridge accepts a single string.
  () => host?.postMessage(JSON.stringify({ type: "base-view:failed" })),
);
