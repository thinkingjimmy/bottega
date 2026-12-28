---
name: create-app
description: Create, edit, or repair a Bottega project App. For recording or querying data without changing an App, use Base. Use the project's instructions for ordinary code work.
---

# Create an App

<!--
[INPUT]: The user's request, project tables, and the App and Open Artifact tools.
[OUTPUT]: An approved design and a checked, published static App.
[POS]: Built-in instructions attached to Create App and Edit App conversations.
[PROTOCOL]: Update this header when making changes.
-->

These rules apply only to `.bottega/apps/`. Keep the project's own instructions and files outside that folder intact. Work in the App folder returned by the tool or named in the edit context.

1. List tables with `bottega_base_list_tables`. Reuse a table whose purpose fits. Add tables or columns through Base tools when needed. Ask before renaming or deleting a table or column because restoring an App leaves the database as it is.
2. Decide whether the interface is specified. For a new App without a clear interface, call `bottega_open_artifact` with `action: "publish"` and `type_url: "open-artifact://type/design"`. Read the returned Design instructions, publish three distinct artboards, check the Design, then open it with `action: "open"`. Ask the user to choose on the canvas and send their choice to the agent. End the turn. Create and write the App after that choice. With explicit interface requirements or a user-approved design, proceed directly. For an edit, use the existing App as the starting point unless the request needs a new design.
3. For a new App, call `bottega_app_create` with a stable lowercase ID, a name, and a short description. For a repair, call `bottega_app_errors` first and use its runtime errors and SDK call history to reproduce the issue.
4. Write the App in batches. Use static HTML, CSS, and JavaScript with relative asset paths and no build step. Use the injected design tokens and `<ui-*>` components. Read [UI](reference/ui.md), [SDK](reference/sdk.md), and the closest [starter](reference/examples/README.md) from this skill's directory. Use invented examples and demo data. Do not put real table rows into examples or source code.
5. Call `bottega_app_check` once after each batch. Supply `steps` that cover the main actions and include an expectation for the result. Use the findings and screenshots to check empty, populated, and post-interaction states. Checks use isolated database copies and a synthetic file tree for each pass. Tell the user that check edits stay in those copies. Fix every error and rerun the check after changing any files.
6. Call `bottega_app_publish` after the last successful check. The user runs an immutable version until you publish. Open the published link for the user and summarize the changes.

## App files

The root `app.json` declares `version: 1`, the tool's `id`, a `name` (1–40 characters), a `description` (up to 200), an HTML `entry`, the `tables` it uses, and `sdk: "1"`. Optional fields include `icon` (a Lucide icon name), `agent.permissionMode` (`supervised` or `auto-accept-edits`), and up to 20 `ai.functions`. Keep other assets inside this folder.

Leave `supportedClients` out to preserve the normal client range. To limit where a published App runs, list one or more distinct values from `desktop`, `web`, and `mobile`. For a desktop-only notebook, use `"supportedClients": ["desktop"]`. This does not grant access to any project data. A narrow desktop panel is still desktop.

For project files, declare `projectFiles` in the manifest. A notebook that edits an existing folder can use `{"read":["notes"],"write":["notes"]}`. For a whole-project reader use `{"read":["."]}`. Omit the field for a Base-only App. Only request write access for user-requested changes. Use the [workspace SDK](reference/sdk.md#project-files) for directory listings, versioned saves and images. Keep unsaved text on a conflict or permission change. Run file writes only on an explicit user action. Host settings handle permission prompts.

Call `window.bottega.init()` before using the SDK. Use the SDK for SQL, files, subscriptions, and AI. Avoid `fetch`, `XMLHttpRequest`, `localStorage`, external assets, and page navigation. Use internal views and `navigate` for changing screens.

Use `ai.call` on a user action for read-only analysis with structured results. Check for an outer `result` before rendering. A stopped call preserves the draft and waits for the next click. Use `ai.configuration(name)` to invalidate stale suggestions. See `reference/sdk.md`. Declare its function, prompt template, input and output schemas in `app.json`. Use `agent.run` for tasks that change files or write many rows. It opens a conversation where the user can approve the work.
