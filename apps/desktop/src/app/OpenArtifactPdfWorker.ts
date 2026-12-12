/**
 * [INPUT]: An already captured Data editor HTML snapshot on standard input.
 * [OUTPUT]: PDF bytes on standard output from a hidden, isolated Electron window.
 * [POS]: The packaged macOS Data export fallback when Chromium is unavailable.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- This worker runs before the desktop runtime.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as Electron from "electron";

const scheme = "bottega-artifact-print";
const documentUrl = `${scheme}://snapshot/`;
const maximumInputBytes = 16 * 1024 * 1024;
const policy =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

async function readSnapshot() {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const received of process.stdin) {
    const chunk = Buffer.isBuffer(received) ? received : Buffer.from(String(received));
    length += chunk.length;
    if (length > maximumInputBytes) throw new Error("The dashboard snapshot exceeds 16 MB.");
    chunks.push(chunk);
  }
  const html = Buffer.concat(chunks, length).toString("utf8");
  if (!html.startsWith("<!doctype html>") || !html.includes("<head>"))
    throw new Error("An HTML snapshot is required.");
  return html;
}

async function printSnapshot() {
  const { app, BrowserWindow, protocol, session } = Electron;
  if (!app.isPackaged) throw new Error("The Data PDF helper requires the installed Bottega app.");
  const profile = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "bottega-pdf-profile-"));
  let window: Electron.BrowserWindow | undefined;
  try {
    app.setPath("userData", profile);
    app.setPath("sessionData", profile);
    app.setActivationPolicy("accessory");
    app.commandLine.appendSwitch("disable-background-networking");
    app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND");
    protocol.registerSchemesAsPrivileged([
      { scheme, privileges: { standard: true, secure: true } },
    ]);
    const html = await readSnapshot();
    await app.whenReady();
    const isolated = session.fromPartition("bottega-artifact-print");
    isolated.webRequest.onBeforeRequest(({ url }, respond) => {
      respond({ cancel: url !== documentUrl && !url.startsWith("data:image/") });
    });
    isolated.protocol.handle(scheme, (request) =>
      request.url === documentUrl
        ? new Response(html, {
            headers: {
              "content-type": "text/html; charset=utf-8",
              "content-security-policy": policy,
            },
          })
        : new Response(null, { status: 404 }),
    );
    window = new BrowserWindow({
      show: false,
      webPreferences: { session: isolated, javascript: false, sandbox: true },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    await window.loadURL(documentUrl);
    const pdf = await window.webContents.printToPDF({
      printBackground: true,
      generateTaggedPDF: true,
      margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
    });
    await new Promise<void>((resolve, reject) => {
      process.stdout.write(pdf, (error) => (error ? reject(error) : resolve()));
    });
  } finally {
    window?.destroy();
    NodeFS.rmSync(profile, { recursive: true, force: true });
  }
}

void printSnapshot().then(
  () => Electron.app.exit(0),
  (error: unknown) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : "The dashboard could not be printed."}\n`,
    );
    Electron.app.exit(1);
  },
);
