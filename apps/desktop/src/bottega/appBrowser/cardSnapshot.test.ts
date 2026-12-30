/**
 * [INPUT]: Synthetic card DOM fixtures representing multi-layout feed cards, excluded/editable subtrees, and oversized inputs.
 * [OUTPUT]: Unit tests verifying nodeMarkers tag projection, `<br>` and short `img[alt]`, path normalization, stripping of raw ids/secrets, and fail-closed 32 KiB truncation.
 * [POS]: DOM unit tests for apps/desktop/src/bottega/appBrowser/cardSnapshot.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import {
  projectCardSnapshot,
  snapshotCardIdentitySignature,
  type CardSnapshotProjectorConfig,
} from "./cardSnapshot.ts";

const config: CardSnapshotProjectorConfig = {
  origin: "https://reader.example",
  allowedLinks: ["/{handle}/item/{digits}"],
  exclude: ["[role=dialog]", "form", "[data-testid=sponsored]"],
  nodeMarkers: [
    { tag: "author", attr: "id", suffix: "-author" },
    { tag: "text", attr: "id", suffix: "-text" },
    { tag: "time", attr: "id", suffix: "-time" },
    { tag: "promoted", attr: "id", suffix: "-promoted" },
  ],
  maxSnapshotBytes: 32_768,
};

function makeCard(html: string): Element {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html.trim();
  const root = wrapper.firstElementChild;
  if (!root) throw new Error("Expected root element");
  return root;
}

it("projects classic cards with <br>, short img[alt], normalized paths, and strips secrets and query strings", () => {
  const card = makeCard(`
    <article data-testid="card" id="secret-raw-id" class="styled" style="color:red">
      <a href="/alice/item/12345?tracking=1#frag"><time datetime="2026-12-25T10:00:00.000Z"></time></a>
      <a href="https://evil.example/alice/item/99999">external</a>
      <div data-testid="body">Line 1<br>Line 2<img alt="🔥" src="https://cdn.example/emoji.svg"><img alt="very long image description over sixteen chars" src="https://cdn.example/photo.jpg"></div>
      <div role="link">
        <a href="/bob/item/67890?ref=quote">quote</a>
        <div data-testid="body">Quoted line</div>
      </div>
      <input type="password" value="hunter2">
      <div contenteditable="true">Draft secret</div>
      <div aria-hidden="true">Hidden text</div>
      <form><button>Submit</button></form>
    </article>
  `);

  const projected = projectCardSnapshot(card, config);
  expect(projected.bodyTruncated).toBe(false);
  expect(projected.structuralTruncated).toBe(false);
  expect(projected.snapshot).not.toBeNull();

  const serialized = JSON.stringify(projected.snapshot);
  expect(serialized).toContain("/alice/item/12345");
  expect(serialized).toContain("/bob/item/67890");
  expect(serialized).toContain('"tag":"br"');
  expect(serialized).toContain('"alt":"🔥"');
  expect(serialized).not.toContain("very long image description");
  expect(serialized).not.toContain("cdn.example");
  expect(serialized).not.toContain("tracking=1");
  expect(serialized).not.toContain("evil.example");
  expect(serialized).not.toContain("secret-raw-id");
  expect(serialized).not.toContain("hunter2");
  expect(serialized).not.toContain("Draft secret");
  expect(serialized).not.toContain("Hidden text");
  expect(serialized).not.toContain("Submit");
  expect(snapshotCardIdentitySignature(projected.snapshot!)).toBe(
    "links:/alice/item/12345|/bob/item/67890",
  );
});

it("projects modern data-href cards with nodeMarkers tags without leaking raw ids", () => {
  const normal = makeCard(`
    <div role="article" data-href="/carol/item/55555?src=feed">
      <div id="card-1-author"><span>Carol</span></div>
      <span id="card-1-time">2h</span>
      <div id="card-1-text">Hello world</div>
    </div>
  `);
  const promoted = makeCard(`
    <div role="article" data-href="/carol/item/55555">
      <div id="card-2-author"><span>Carol</span></div>
      <span id="card-2-promoted">2h</span>
      <div id="card-2-text">Hello world</div>
    </div>
  `);

  const normalSnap = projectCardSnapshot(normal, config);
  const promotedSnap = projectCardSnapshot(promoted, config);

  expect(normalSnap.snapshot?.path).toBe("/carol/item/55555");
  expect(snapshotCardIdentitySignature(normalSnap.snapshot!)).toBe("root:/carol/item/55555");
  expect(JSON.stringify(normalSnap.snapshot)).toContain('"tags":["time"]');
  expect(JSON.stringify(normalSnap.snapshot)).not.toContain("card-1-");
  expect(JSON.stringify(promotedSnap.snapshot)).toContain('"tags":["promoted"]');
  expect(JSON.stringify(promotedSnap.snapshot)).not.toContain("card-2-");
});

it("trims oversized body text with bodyTruncated=true while preserving structural identity", () => {
  const hugeBody = "字".repeat(15_000);
  const card = makeCard(`
    <div role="article" data-href="/dave/item/77777">
      <div id="x-author">Dave</div>
      <span id="x-time">1m</span>
      <div id="x-text">${hugeBody}</div>
    </div>
  `);

  const projected = projectCardSnapshot(card, config);
  expect(projected.bodyTruncated).toBe(true);
  expect(projected.structuralTruncated).toBe(false);
  expect(projected.snapshot?.path).toBe("/dave/item/77777");
  expect(projected.bytes).toBeLessThanOrEqual(32_768);
});

it("drops structurally oversized cards fail-closed", () => {
  const repeated = Array.from(
    { length: 1_600 },
    (_, i) => `<span data-testid="n${i}">x</span>`,
  ).join("");
  const card = makeCard(`
    <article data-testid="card">
      <a href="/eve/item/88888"><time datetime="2026-12-25T10:00:00Z"></time></a>
      <div>${repeated}</div>
    </article>
  `);

  const projected = projectCardSnapshot(card, config);
  expect(projected.structuralTruncated).toBe(true);
  expect(projected.snapshot).toBeNull();
});

it("excludes stylesheet-hidden descendants and drops cards inside hidden or contenteditable ancestors (F12)", () => {
  const style = document.createElement("style");
  style.textContent = `
    .css-none { display: none; }
    .css-invisible { visibility: hidden; }
    .css-zero { opacity: 0; }
    .css-cv-hidden { content-visibility: hidden; }
  `;
  document.head.append(style);
  const host = document.createElement("div");
  host.innerHTML = `
    <article data-testid="card" id="visible-card">
      <a href="/alice/item/12345"><time datetime="2026-12-25T10:00:00Z"></time></a>
      <p>Visible public text</p>
      <span class="css-none">Hidden via display none class</span>
      <span class="css-invisible">Hidden via visibility class</span>
      <span class="css-zero">Hidden via opacity class</span>
      <span class="css-cv-hidden">Hidden via content-visibility class</span>
      <span style="content-visibility: hidden">Hidden via inline content-visibility</span>
    </article>
    <div class="css-none">
      <article data-testid="card" id="card-in-hidden-ancestor">
        <a href="/bob/item/22222"><time datetime="2026-12-25T10:00:00Z"></time></a>
        <p>Secret in hidden ancestor</p>
      </article>
    </div>
    <div contenteditable="true">
      <article data-testid="card" id="card-in-editable-ancestor">
        <a href="/carol/item/33333"><time datetime="2026-12-25T10:00:00Z"></time></a>
        <p>Draft inside editable container</p>
      </article>
    </div>
  `;
  document.body.append(host);
  try {
    const visibleSnap = projectCardSnapshot(host.querySelector("#visible-card")!, config);
    const serialized = JSON.stringify(visibleSnap.snapshot);
    expect(serialized).toContain("Visible public text");
    expect(serialized).not.toContain("Hidden via display none class");
    expect(serialized).not.toContain("Hidden via visibility class");
    expect(serialized).not.toContain("Hidden via opacity class");
    expect(serialized).not.toContain("Hidden via content-visibility class");
    expect(serialized).not.toContain("Hidden via inline content-visibility");

    const hiddenAncestorSnap = projectCardSnapshot(
      host.querySelector("#card-in-hidden-ancestor")!,
      config,
    );
    expect(hiddenAncestorSnap.snapshot).toBeNull();

    const editableAncestorSnap = projectCardSnapshot(
      host.querySelector("#card-in-editable-ancestor")!,
      config,
    );
    expect(editableAncestorSnap.snapshot).toBeNull();
  } finally {
    host.remove();
    style.remove();
  }
});

it("projects only declared thumbnails and keeps image addresses and video sources private", () => {
  const card = makeCard(`
    <article><a href="/alice/item/42">Post</a>
      <img src="https://media.example/avatar/1.jpg">
      <video src="https://media.example/clip.mp4" poster="https://media.example/posters/1.jpg?token=private"></video>
      <div style="background-image:url(https://media.example/photos/2.jpg)"></div>
      <img src="https://media.example/photos/2.jpg">
      <img src="https://media.example.evil/photos/3.jpg">
      <img src="https://media.example/photos-private/4.jpg">
      <img src="https://user@media.example/photos/5.jpg">
      <img src="http://media.example/photos/6.jpg">
      <div hidden><img src="https://media.example/photos/7.jpg"></div>
      <form><img src="https://media.example/photos/8.jpg"></form>
    </article>
  `);
  const requested: string[] = [];
  const readThumbnail = (url: string) => {
    requested.push(new URL(url).pathname);
    return { dataUrl: "data:image/webp;base64,AAAA" };
  };
  expect(JSON.stringify(projectCardSnapshot(card, config))).not.toContain("thumbnail");
  const options: CardSnapshotProjectorConfig = {
    ...config,
    thumbnails: {
      origin: "https://media.example",
      paths: [
        { prefix: "/avatar", kind: "avatar" },
        { prefix: "/photos", kind: "image" },
        { prefix: "/posters", kind: "video" },
      ],
    },
    readThumbnail,
  };
  const { snapshot } = projectCardSnapshot(card, options);
  expect(requested).toEqual(["/avatar/1.jpg", "/posters/1.jpg", "/photos/2.jpg"]);
  const json = JSON.stringify(snapshot);
  expect(json).toContain('"kind":"video"');
  expect(json).toContain("data:image/webp;base64,AAAA");
  expect(json).not.toMatch(/media\.example|token|\.mp4/);

  const small = projectCardSnapshot(card, {
    ...options,
    maxSnapshotBytes: 1_280,
    readThumbnail: () => ({ dataUrl: "data:image/webp;base64," + "A".repeat(2048) }),
  });
  expect(small.bodyTruncated).toBe(false);
  expect(small.structuralTruncated).toBe(false);
  expect(JSON.stringify(small.snapshot)).toContain("/alice/item/42");
  expect(small.bytes).toBeLessThanOrEqual(768);

  const full = makeCard(`<article><a href="/alice/item/42">Post</a>
    ${"<span></span>".repeat(40)}
    <video poster="https://media.example/posters/1.jpg"></video>
  </article>`);
  const plain = projectCardSnapshot(full, config);
  expect(plain.snapshot?.children?.[0]?.path).toBe("/alice/item/42");
  expect(projectCardSnapshot(full, { ...options, maxSnapshotBytes: plain.bytes + 512 })).toEqual(
    plain,
  );
});

const previewConfig: CardSnapshotProjectorConfig = {
  ...config,
  thumbnails: {
    origin: "https://media.example",
    paths: [
      { prefix: "/avatar", kind: "avatar" },
      { prefix: "/photos", kind: "image" },
      { prefix: "/posters", kind: "video" },
    ],
  },
  readThumbnail: () => ({ dataUrl: "data:image/webp;base64,AAAA" }),
};

it("keeps painted decorative previews without exposing their hidden labels or unreadable images", () => {
  const card = makeCard(`<article>
    <a href="/alice/item/45">Post</a>
    <div aria-hidden="true" data-testid="private">
      Secret<a href="/other/item/98"><img alt="private" src="https://media.example/avatar/1.jpg"></a>
      <div hidden><img src="https://media.example/photos/2.jpg"></div>
      <div style="opacity:0"><img src="https://media.example/photos/3.jpg"></div>
      <input value="private">
      <form><img src="https://media.example/photos/4.jpg"></form>
      <div role="dialog"><img src="https://media.example/photos/5.jpg"></div>
      <img id="offscreen" src="https://media.example/photos/6.jpg">
      <span style="background-image:url(https://media.example/posters/7.jpg)"></span>
    </div>
  </article>`);
  for (const node of card.querySelectorAll("img,span")) {
    node.getBoundingClientRect = () => new DOMRect(10, node.id ? -100 : 10, 40, 40);
  }
  const paths: string[] = [];
  const result = projectCardSnapshot(card, {
    ...previewConfig,
    readThumbnail: (url) => {
      paths.push(new URL(url).pathname);
      return { dataUrl: "data:image/webp;base64,AAAA" };
    },
  });
  expect(paths).toEqual(["/avatar/1.jpg", "/posters/7.jpg"]);
  const json = JSON.stringify(result.snapshot);
  expect(json).toContain('"kind":"avatar"');
  expect(json).toContain('"kind":"video"');
  expect(json).not.toMatch(/Secret|private|other|media\.example/);
  const plain = projectCardSnapshot(card, config);
  expect(plain.snapshot?.children).toHaveLength(1);
  const decoration = card.querySelector('[aria-hidden="true"]')!;
  for (const content of ["<span>".repeat(45), "<i></i>".repeat(1500)]) {
    decoration.innerHTML = content;
    expect(projectCardSnapshot(card, previewConfig)).toEqual(plain);
  }
});

it("marks a playing video without fetching its stream, and uses a separate poster only once", () => {
  const card = makeCard(
    `<article><video src="blob:private"><source src="secret.mp4"></video></article>`,
  );
  const bare = projectCardSnapshot(card, previewConfig);
  expect(JSON.stringify(bare.snapshot)).toContain('"thumbnail":{"kind":"video"}');
  expect(JSON.stringify(bare.snapshot)).not.toMatch(/blob:|private|secret|data:image/);
  const player = card.querySelector("video")!;
  player.setAttribute("aria-hidden", "true");
  player.getBoundingClientRect = () => new DOMRect(10, 10, 120, 80);
  expect(JSON.stringify(projectCardSnapshot(card, previewConfig).snapshot)).toContain(
    '"thumbnail":{"kind":"video"}',
  );
  player.style.backgroundImage = "url(https://media.example/posters/1.jpg)";
  expect(JSON.stringify(projectCardSnapshot(card, previewConfig).snapshot)).toContain(
    "data:image/webp",
  );
  player.style.backgroundImage = "";
  player.removeAttribute("aria-hidden");
  const cover = '<img src="https://media.example/posters/1.jpg">';
  for (const layout of [
    `<video></video>${cover}`,
    `<video></video><div>${cover}</div>`,
    '<div style="background-image:url(https://media.example/posters/1.jpg)"><div><video></video></div></div>',
  ]) {
    card.innerHTML = layout;
    const json = JSON.stringify(projectCardSnapshot(card, previewConfig).snapshot);
    expect.soft(json.match(/"kind":"video"/g), layout).toHaveLength(1);
    expect(json).toContain("data:image/webp");
    expect(JSON.stringify(projectCardSnapshot(card, config))).not.toContain("thumbnail");
  }

  card.innerHTML = `<div>${cover}<video></video></div><div><video></video></div>`;
  const pair = JSON.stringify(projectCardSnapshot(card, previewConfig).snapshot);
  expect(pair.match(/"kind":"video"/g)).toHaveLength(2);

  const quote = makeCard(`<article><video></video><div role="link">
    <span data-testid="tweetText">Quoted</span><img src="https://media.example/posters/2.jpg">
  </div></article>`);
  const children = projectCardSnapshot(quote, previewConfig).snapshot?.children;
  expect(children?.[0]?.thumbnail).toEqual({ kind: "video" });
  expect(children?.[1]?.children?.[1]?.thumbnail?.dataUrl).toContain("data:image/webp");
  quote.querySelector("img")!.remove();
  quote.querySelector("div")!.style.backgroundImage = "url(https://media.example/posters/2.jpg)";
  const painted = projectCardSnapshot(quote, previewConfig).snapshot?.children;
  expect(painted?.[0]?.thumbnail).toEqual({ kind: "video" });
  expect(painted?.[1]?.thumbnail?.dataUrl).toContain("data:image/webp");
});

it("keeps full previews out of snapshots and only attaches a reference with consent", () => {
  const card = makeCard(`<article><img src="https://media.example/photos/1.jpg"></article>`);
  const ref = "R".repeat(43);
  const readThumbnail = () => ({ dataUrl: "data:image/webp;base64,AAAA", ref });
  const options = { ...previewConfig, readThumbnail };
  expect(JSON.stringify(projectCardSnapshot(card, options))).not.toContain(ref);
  const projected = projectCardSnapshot(card, {
    ...options,
    thumbnails: { ...previewConfig.thumbnails!, cache: true },
  });
  expect(projected.snapshot?.children?.[0]?.thumbnail).toEqual({
    kind: "image",
    ...readThumbnail(),
  });
});
