<!--
[INPUT]: Schema details for Bottega's embedded ui-journey-review builder and viewer.
[OUTPUT]: Reference format and examples for single-theme and dual-theme spec.json / journey.json files.
[POS]: On-demand reference companion for apps/server/skills/ui-review/SKILL.md.
[PROTOCOL]: Update this header when making changes.
-->

# UI Journey Spec & Format Reference

Author a concise `spec.json` inside `.bottega/ui-reviews/<slug>/` with screenshots under `.bottega/ui-reviews/<slug>/assets/`, then call `bottega_ui_review_build({ inputPath: ".bottega/ui-reviews/<slug>/spec.json" })`.

The builder automatically:

- Measures PNG/JPEG/WebP dimensions and computes SHA-256 digests and Oklab placeholders.
- Lays out the main spine left-to-right and arranges collapsible branches into non-overlapping grids.
- Writes the resolved v2 `journey.json` beside `spec.json` and builds the offline viewer bundle in `site/`.

## Single-Theme Example (`light`-only or `dark`-only)

Omit the unavailable theme variant cleanly. Every screen must share at least one common theme (`light` on all screens, `dark` on all screens, or both on all screens).

```json
{
  "id": "settings-flow",
  "title": "Settings Flow",
  "subtitle": "Web · Light only",
  "platform": "desktop-web",
  "evidence": {
    "scope": "Desktop web settings navigation and validation error recovery on commit a1b2c3d.",
    "verified": [
      "Opening Settings from sidebar navigates to General tab",
      "Saving empty API URL shows inline validation error and preserves input"
    ],
    "unverified": [
      "Dark mode (not implemented for this page)",
      "OAuth callback redirect (requires external IdP credentials)"
    ],
    "limitations": ["Captured against local fixture workspace data"]
  },
  "defaultProvenance": {
    "sourceRevision": "a1b2c3d",
    "device": "Desktop Browser 1440x900",
    "runtime": "Bottega Browser panel",
    "locale": "en-US",
    "captureDate": "2026-04-01",
    "fixture": true,
    "capture": "preview_snapshot"
  },
  "screens": {
    "home": {
      "title": "Workspace",
      "variants": {
        "light": { "src": "assets/home-light.png" }
      }
    },
    "settings": {
      "title": "Settings",
      "variants": {
        "light": { "src": "assets/settings-light.png" }
      }
    },
    "validationError": {
      "title": "Validation Error",
      "variants": {
        "light": { "src": "assets/settings-error-light.png" }
      }
    }
  },
  "nodes": [
    {
      "id": "home",
      "kind": "screen",
      "title": "Workspace",
      "state": "Initial loaded state",
      "screen": "home"
    },
    {
      "id": "settings",
      "kind": "screen",
      "title": "Settings",
      "state": "General tab active",
      "screen": "settings"
    }
  ],
  "edges": [{ "from": "home", "to": "settings", "label": "Open settings" }],
  "branches": [
    {
      "id": "invalid-save",
      "from": "settings",
      "title": "Invalid input & retry",
      "action": "See validation error",
      "nodes": [
        {
          "id": "settingsError",
          "kind": "screen",
          "title": "Validation Error",
          "state": "Inline error banner",
          "screen": "validationError"
        }
      ],
      "edges": [
        { "from": "settings", "to": "settingsError", "label": "Submit invalid", "tone": "error" }
      ]
    }
  ]
}
```

## Dual-Theme Example (`light` + `dark`)

Provide both `light` and `dark` entries under `variants` on every screen to enable whole-canvas theme switching:

```json
"screens": {
  "home": {
    "title": "Workspace",
    "variants": {
      "light": { "src": "assets/home-light.png" },
      "dark": { "src": "assets/home-dark.png" }
    }
  }
}
```

## Field Rules

- **Node IDs**: CSS-safe (`/^[A-Za-z][A-Za-z0-9_-]*$/`), unique across main spine and all branches.
- **Node kinds**:
  - `screen`: Requires `screen` matching a key in `screens`. Optional `width` (defaults to `320` for `desktop-web`, `160` for `mobile`).
  - `decision`: Diamond decision node with `title`.
  - `text`: Text-only step with `title` and optional `state`.
- **Edges**: `{ "from": "nodeA", "to": "nodeB", "label": "Optional label", "tone": "neutral" | "error" }`. Use `"error"` only for failure/error transitions.
- **Branches**:
  - `from`: Must reference a main-spine `screen` node ID.
  - `id`, `title`, `action`: Non-empty labels; `action` appears on the trigger button below the origin screen.
  - `hotspot` (optional): `[leftPct, topPct, widthPct, heightPct]` in `0..100` highlighting the clickable trigger region on the origin screenshot.
  - `nodes` & `edges`: Branch-local nodes and edges (edges may connect from main spine nodes into branch nodes).
- **Capture paths**: Must stay inside `assets/` relative to the directory containing `spec.json` (no `..`, no absolute paths, no symlinks escaping the review directory). Only `.png`, `.jpg`, `.jpeg`, `.webp` are accepted.
- **Provenance**: Required on every variant (inherited from `defaultProvenance`, with `theme` automatically set to `"light"` or `"dark"` by `layoutJourney`):
  - `sourceRevision`, `device`, `runtime`, `locale`, `captureDate`: non-empty strings.
  - `fixture`: boolean (`true` for seeded/test fixtures, `false` for live data).
  - `capture` (optional): capture method note (e.g. `"preview_snapshot"`, `"agent-device screenshot"`).
