/**
 * [INPUT]: The native host's labels, optional PNG and save acknowledgments.
 * [OUTPUT]: An offline editor using the native WebView's message bridge.
 * [POS]: Mobile entry point for the same sketch workspace used on the Web.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createRoot } from "react-dom/client";
import SketchWorkspace from "../ui/SketchWorkspace";
import type { SketchLabels } from "@t3tools/shared/bottega/sketch-labels";
import "./standalone.css";

declare global {
  interface Window {
    ReactNativeWebView: { postMessage(message: string): void };
    bottegaSketch: {
      open(labels: SketchLabels, initial: string | null, dark: boolean): void;
      saved(ok: boolean, errorCode?: string): void;
    };
  }
}
const root = createRoot(document.getElementById("sketch")!);
let session = 0;
let receipt: { resolve(): void; reject(error: Error): void } | undefined;
// oxlint-disable-next-line unicorn/require-post-message-target-origin -- the native WebView bridge takes exactly one string
const post = (message: object) => window.ReactNativeWebView.postMessage(JSON.stringify(message));
window.bottegaSketch = {
  open(labels, initial, dark) {
    document.documentElement.classList.toggle("dark", dark);
    const read =
      initial === null
        ? null
        : async () => (await fetch("data:image/png;base64," + initial)).blob();
    root.render(
      <SketchWorkspace
        key={++session}
        labels={labels}
        read={read}
        close={() => post({ type: "close" })}
        save={async (file) => {
          const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1]!);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
          });
          return new Promise<void>((resolve, reject) => {
            receipt = { resolve, reject };
            post({ type: "save", name: file.name, base64: data });
          });
        }}
      />,
    );
  },
  saved(ok, errorCode) {
    const pending = receipt;
    receipt = undefined;
    if (ok) pending?.resolve();
    else pending?.reject(new Error(errorCode ?? "SKETCH_EXPORT_FAILED"));
  },
};
post({ type: "ready" });
