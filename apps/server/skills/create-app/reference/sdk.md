# Bottega App SDK

<!--
[INPUT]: The project App iframe and the host-injected runtime.
[OUTPUT]: The SDK calls and check steps available to App authors.
[POS]: Reference for the built-in Create App skill.
[PROTOCOL]: Update this header when making changes.
-->

Start with `const app = window.bottega; const context = await app.init();`. The read-only `app.version` is `"1"`. The live context gives `appId`, `projectId`, `locale`, `theme`, `surface`, `route`, and `canWrite`. Disable write actions when `canWrite` is false. Use the current locale when formatting.

| Interface                                                         | Result and use                                                                                                                                                                                                                               |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db.query(sql, params?, { limit?, offset?, withTableVersion? }?)` | `{ rows, hasMore, tableVersion? }`. Use one read-only SQL statement and parameters. Page results with a limit of 1–500.                                                                                                                      |
| `db.exec(sql, params?, { guard? }?)`                              | `{ changes, lastInsertRowid, rejected? }`. Use one INSERT, UPDATE or DELETE. A delete guard uses `{ kind: "delete", table, version }` from a versioned query. An insert can use `{ kind: "insert", table }` to require a usable primary key. |
| `db.migrate({ name, sql, tables? })`                              | `{ id }`. Include `{ name, description, groupLabel? }` for each new table. Use only when the App itself adds schema at the user's request.                                                                                                   |
| `db.tables()`                                                     | Table names, descriptions, columns, and row counts.                                                                                                                                                                                          |
| `db.subscribe(tables, callback)`                                  | Unsubscribe function. The callback receives `{ tables, schemaChanged }`. An empty list watches the project database.                                                                                                                         |
| `files.put(blob, name)`                                           | `{ id, url }`. Save the returned ID in the database when you need the attachment later.                                                                                                                                                      |
| `files.url(id)`                                                   | The current signed URL for a project attachment.                                                                                                                                                                                             |
| `assets.renew()`                                                  | Refresh the attachment URL grant.                                                                                                                                                                                                            |
| `ai.call(name, input?)`                                           | `{ result }` for a function declared in the manifest.                                                                                                                                                                                        |
| `agent.run({ prompt, title? })`                                   | `{ threadId }`. Track the task through the conversation and `agentdone`.                                                                                                                                                                     |
| `on(event, callback)`                                             | Unsubscribe function. Supported events are `themechange`, `localechange`, `permissionschange`, `navigate`, `fileaccesschange`, and `agentdone`.                                                                                              |

Use `?` for SQL values. Bind strings, finite numbers, booleans and null. Large integers can return as strings. Use `textContent` for values read from tables. Listen for `fileaccesschange` to refresh image URLs. `agentdone` reports `{ threadId, status }` with status `completed`, `failed`, or `cancelled`.

## AI function declaration

Add entries to `app.json` under `ai.functions`. Each needs a unique lowercase `name` with letters, digits or underscores, a `description`, a `prompt` of up to 4,000 characters, and synchronous JSON Schemas `input` and `output` of type `object`. Use `{{field}}` with an input field name such as `{{月份}}` or `{{cost-center}}`. The host validates values before substitution and serializes objects and arrays as JSON. `access` defaults to `none`. Use `read-project` only when the analysis needs to inspect project files and the chosen agent supports that mode.

## App check

Supply at most ten steps. Use stable, narrow selectors and predictable fixture values. The check validates AI inputs and sample results against the manifest. Add a valid result to `output.examples` when the check cannot generate a sample.

```json
[
  { "do": "fill", "selector": "#name", "value": "Sample entry" },
  { "do": "click", "selector": "#save" },
  { "do": "expect", "selector": "#status", "text": "Saved" }
]
```

Use `{ "do": "press", "key": "Enter" }` for a focused control, and `count` on an expectation when the exact number of matches matters. Run a second check after fixing any findings or changing files.
