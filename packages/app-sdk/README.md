# app-sdk/

> L2 | Parent [Repository README](../../README.md)

- `package.json` exposes the browser script to the host build.
- `sdk.js` is the standalone browser SDK. The host injects it into every published App entry. The mobile wrapper relays the same messages to React Native and carries attachment contents as Base64.

Await `window.bottega.init()` before reading `window.bottega.context` or building an attachment URL with `files.url(id)`. Use `db.subscribe(tables, callback)` to refresh after a commit. The return value stops the subscription. SDK errors and script load failures go to the host's runtime error history.

Use `context.route` and `on("navigate")` to follow a host link without replacing the document. Use `context.canWrite` and `on("permissionschange")` to show read-only controls. Use `on("localechange")` to follow the host language.

Native Base uses `ui.shareCsv(name, text)` to open the system file sheet. The bridge accepts a CSV of up to 25 MiB. Browser Base downloads the generated CSV.

Keep the attachment ID to build a fresh URL with `files.url(id)` when needed. Subscribe to `fileaccesschange` to update pending downloads when the host renews the file URL prefix.

The host keeps SDK runtime paths and the loaded snapshot's non-entry assets valid when it renews access. Apps can call `await assets.renew()` before importing deferred modules. Each document reports its original static resource directory when the SDK connects.

Use `db.query(sql, params, { withTableVersion: table })` to obtain a version for a delete confirmation. Pass `{ guard: { kind: "delete", table, version } }` to `db.exec` to check that version before deleting. Use `{ guard: { kind: "insert", table } }` or `{ guard: { kind: "insertBatch", table } }` to require usable primary keys after triggers finish. A rejected guard rolls back the transaction and reports zero changes. Pass `expectedChanges` to roll back if the statement changes a different number of rows.

Use `crossorigin="anonymous"` on external classic scripts to include their messages and stack traces in runtime reports.

See the [App SDK and bridge contracts](../../docs/bottega/interfaces.md#5-sdk) for method signatures.

[PROTOCOL]: Update this header when making changes.
