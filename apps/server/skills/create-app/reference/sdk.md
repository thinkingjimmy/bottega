# Bottega App SDK

<!--
[INPUT]: The project App iframe and the host-injected runtime.
[OUTPUT]: The SDK calls and check steps available to App authors.
[POS]: Reference for the built-in Create App skill.
[PROTOCOL]: Update this header when making changes.
-->

Start with `const app = window.bottega; const context = await app.init();`. The read-only `app.version` is `"1"`. The live context gives `appId`, `projectId`, `locale`, `theme`, `surface`, `route`, and `canWrite`. Use `canWrite` for Base changes. Project file access has separate rules. Use the current locale when formatting.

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
| `ai.call(name, input?)`                                           | `{ result }` on success or `{ status }` if the host stops the call.                                                                                                                                                                          |
| `agent.run({ prompt, title? })`                                   | `{ threadId }`. Track the task through the conversation and `agentdone`.                                                                                                                                                                     |
| `on(event, callback)`                                             | Unsubscribe function. Supported events are `themechange`, `localechange`, `permissionschange`, `workspacepermissionschange`, `aiconfigurationchange`, `navigate`, `fileaccesschange`, and `agentdone`.                                       |

### Structured App AI

Run a declared function on an explicit user action. The host chooses the Agent, displays any account change and handles the queue. Never ask for keys or add a model picker. `ai.configuration(name)` is an opaque per-function cache version. Include it in the cache key with the input revision and function version. Invalidate displayed suggestions on `aiconfigurationchange`. A missing configuration means the function is unavailable.

```js
async function reviewClick() {
  const revision = draft.revision;
  const config = app.ai.configuration("review");
  if (!config) return showAppSettingsHint();
  const reply = await app.ai.call("review", { text: draft.text });
  if (!Object.hasOwn(reply, "result")) {
    if (reply.status === "selection_changed") return askToClickAgain();
    if (reply.status === "agent_unavailable") return showAppSettingsHint();
    return showAccessOrVersionHint(reply.status);
  }
  if (draft.revision !== revision || app.ai.configuration("review") !== config) return;
  renderSuggestions(reply.result);
}
```

A stop resolves normally. Preserve the draft on `stale_snapshot`, `stale_grant` and `permission_denied`. Never automatically replay a stopped request or switch to `agent.run`. An installed project App can use only host-approved `access: "none"` functions and cannot launch tool tasks.

Use `?` for SQL values. Bind strings, finite numbers, booleans and null. Large integers can return as strings. Use `textContent` for values read from tables. Listen for `fileaccesschange` to refresh image URLs. `agentdone` reports `{ threadId, status }` with status `completed`, `failed`, or `cancelled`.

## Project files

A static App can request `"projectFiles":{"read":["notes"],"write":["notes"]}` in `app.json`. For the whole project use `"read":["."]` and add `"write":["."]` only if the user wants project-wide changes. A writing directory must be inside a reading directory. Omit `write` for a viewer. Keep resources local. The host owns permission prompts. If the SDK or `app.context.workspace` is missing, explain that file access needs a current host and a published declaration.

- `workspace.list({path, cursor?, limit?})` returns `{status:"ok", entries, nextCursor}`. Each entry includes a project-relative `path`, `type` and optional `size` and `mtimeMs`. Start with `"notes"` for a scoped App or `"."` for the root. Continue through empty pages until `nextCursor === null`. Restart the directory on `stale_cursor`. Other failures need a visible explanation and retry.
- `workspace.readText({path})` returns `text, revision, eol, size, mtimeMs`. Use `"README.md"` for a root file. Preserve the original line endings. `workspace.writeText({path, text, expectedRevision})` updates an existing UTF-8 file up to 1 MiB and returns the next revision. On `conflict` keep the user's input and offer to compare the current disk copy. Never retry with a new revision automatically.
- `workspace.readBlob({path})` returns a complete `blob` and `size`. `workspace.createBlob({path, blob})` creates an image in an existing directory and returns `path, size`. The SDK handles chunks. Ask for another name on `already_exists`. The platform limit is 25 MiB. Check `writeLimits` for smaller package limits.
- Always check `status` first. `permission_denied`, `stale_grant`, `stale_snapshot`, `not_found`, `unsupported_format` and `too_large` are ordinary results. Preserve the draft when access changes. A restored version needs reopening through the host.

Use the live `app.context.workspace` for effective read and write directory rules, operation limits and the restriction reason. Recompute controls after `workspacepermissionschange`. Use the same check for Save, keyboard shortcuts, paste and uploads. An example for a static notebook with an existing textarea, status line and Save button follows.

```js
const workspace = app.workspace;
const path = "notes/demo.md";
const opened = await workspace.readText({ path });
if (opened.status === "ok") {
  let revision = opened.revision;
  editor.value = opened.text;
  let saving = false;
  function refresh() {
    const allowed = workspace.canWrite({ operation: "writeText", path });
    editor.readOnly = !allowed;
    save.disabled = saving || !allowed;
    mode.textContent = allowed ? "" : "View only";
  }
  app.on("workspacepermissionschange", refresh);
  refresh();
  save.onclick = async () => {
    if (save.disabled) return;
    saving = true;
    refresh();
    try {
      const text = editor.value;
      const result = await workspace.writeText({ path, text, expectedRevision: revision });
      if (result.status === "ok") {
        revision = result.revision;
        notice.textContent = text === editor.value ? "Saved" : "New edits pending";
      } else {
        notice.textContent =
          result.status === "conflict"
            ? "The file changed. Compare both copies before saving."
            : "Save failed (" + result.status + ")";
      }
    } catch {
      notice.textContent = "Could not reach the host. Your edits are still here.";
    } finally {
      saving = false;
      refresh();
    }
  };
} else {
  editor.readOnly = save.disabled = true;
  notice.textContent = "Could not read the note (" + opened.status + ")";
}
```

## AI function declaration

Add entries to `app.json` under `ai.functions`. Each needs a unique lowercase `name` with letters, digits or underscores, a `description`, a `prompt` of up to 4,000 characters, and synchronous JSON Schemas `input` and `output` of type `object`. Use `{{field}}` with an input field name such as `{{月份}}` or `{{cost-center}}`. The host validates values before substitution and serializes objects and arrays as JSON. `access` defaults to `none`. Use `read-project` only when the analysis needs to inspect project files and the chosen agent supports that mode.

## App check

Each pass starts with a fresh synthetic project tree. The empty database pass gives read-only file access. The interactive pass permits declared writes in a disposable copy. Use `notes/demo.md` for the notebook, `README.md` for a root example or `demo.md` under a declared subdirectory. Check a visible read-only state and a user-triggered save. Keep the result visible for an expectation. Project files, real grants and real Agent tasks stay outside the check.

Supply at most ten steps. Use stable, narrow selectors and predictable fixture values. The check validates AI inputs and sample results against the manifest. Add a valid result to `output.examples` when the check cannot generate a sample.

```json
[
  { "do": "fill", "selector": "#name", "value": "Sample entry" },
  { "do": "click", "selector": "#save" },
  { "do": "expect", "selector": "#status", "text": "Saved" }
]
```

Use `{ "do": "press", "key": "Enter" }` for a focused control, and `count` on an expectation when the exact number of matches matters. Run a second check after fixing any findings or changing files.
