# Open Artifact

> L2 | Parent [Server README](../../README.md)

- `Daemon.ts` owns the pinned loopback daemon, registers the eight bundled types, and gives the daemon a pipe that closes when Bottega exits.
- `FeedbackAuthorization.ts` authorizes feedback, Sheets Excel imports, and Sheets connected-table refreshes from native tabs, streamed controllers, and remote desktop tunnels. Streamed requests match the active card's Shell, direct owner mount, and registered loopback type server. An attached native tab uses the active desktop bootstrap session. Both operations require preview and orchestration permissions.
- `Harness.ts` accepts callbacks on the daemon's bidirectional JSON-RPC socket after authentication.
- `Adapter.ts` attaches threads to the Harness with their workspace or worktree. Tool calls, card reopening, and direct on-device URL resolution verify the current artifact owner. Discovery scopes recommendations and pagination to the calling conversation.
- `Runtime.ts` resolves the installed package, including Electron's unpacked files, and runs the daemon and registered editor workers in standalone CLI archives.
- `ThreadArtifacts.ts` saves each card with its verified type, resolves card loopback URLs without spawning a server browser tab for on-device mobile viewing, links owner feedback to the original conversation, and sends task results to the caller. Cards saved without a type can reopen after live ownership verification.
- `ThreadArtifacts.test.ts` checks callback attribution, body preservation, typed card binding, and retries using isolated conversation and queue fixtures.
- `ManagedMode.test.ts` verifies the real patched daemon's loopback binding, browser downloads, feedback gating, held-back upstream features, and 0.17.0 artifact and receipt compatibility.

The managed daemon creates artifacts under `.bottega/artifacts/` in the conversation’s workspace or worktree and serves private previews over loopback. A Shell reached as `localhost` gets its editor under `localhost`, because the iOS device preview cannot carry `127.0.0.1`. It sets `OPEN_ARTIFACT_DOWNLOADS=browser` so upstream `ShellBoot.computer` routes exports to the owner's current paired device through the browser or desktop preview, and the managed server rejects legacy requests to write exports to the host's Downloads folder. Data PDF can use a fresh packaged Mac's Electron runtime in a hidden, temporary profile when neither the pinned preview browser nor system Chrome is available.

The CLI patch supplies the daemon's ownership pipe handler, HTTP authorization hooks, and feedback outbox. If the primary outbox cannot write, the daemon saves the receipt in its own inbox. It drains both stores in submission order per conversation and retries each receipt until orchestration accepts it or the conversation is deleted. Archived conversations pause their own queue. Before the daemon saves feedback, the host measures the assembled provider message, including expanded assistant quotes. The host discards unaccepted over-limit receipts recovered from older outboxes so later feedback can continue.

The host stores the full agent prompt as message text. Owner requests supply `userText` and `selectionSnapshot` for chat display and copying. The managed editors preserve surrounding whitespace and let the host check long feedback before accepting it. Stored receipts from earlier versions and generated actions can also supply Bottega feedback entries. System task results use Bottega attribution.

The managed title bar refreshes the current artifact. Design reads the current file list and merges changed artboards into the mounted editor so its camera, selection, and feedback draft survive. During playback, refresh then restarts from the artboard that opened the preview. The Restart icon in the fullscreen floating controls or on the active canvas artboard recreates the preview without fetching files. The fullscreen controls float over the stage. Fill and Fit share the playback toolbar and use the theme's foreground and surface colors to mark the selected mode. Other types use the Shell's editor reload.

The managed Shell opens Ask Agent as a card over the editor. The Design title bar offers Version history, all comments, and refresh. Its history and resizable properties panels use the same floating card as Ask Agent, below the canvas controls. Opening properties, history, or the comment list closes the other two. Design reports when history opens so the Shell can hide an open Ask Agent card without losing its draft. The cards slide in when the device allows motion.

Design's toolbars, menus, and floating panels use the host's standard button radius across the Shell, editor, and comment overlay. Design defaults to the bottom toolbar and keeps a saved position using upstream's toolbar-position control. Design hides the duplicate zoom-menu control when the Shell title menu already presents it.

The canvas toolbar uses Bottega's hover color and highlights the selected tool with the primary action colors. Its tool options, Comment, and Ask Agent follow the same states. The canvas and Shell Ask Agent forms share Bottega's field borders and focus colors in light and dark appearances.

The title menu marks the current artifact in the switch submenu. The count stays with the All artifacts action.

When the Shell is opened on `localhost` (such as iOS "Open on this device" through the preview tunnel), `shellBoot` aligns loopback `127.0.0.1` editor URLs via `shellEditorAddress` and isolates in-flight `shellOpens` per request `Host` so `127.0.0.1` and `localhost` Shells each register their own CORS origin. The bundled editors also raise their Shell capability handshake timeout (`wantTimeoutMs` to 15s and the outer capability lookup timeout to 20s) so remote preview tunnels on iOS and Android over cellular or relay connections do not fail before `_api/session` answers, and managed Shell and editor pages provide a `crypto.getRandomValues`-backed `crypto.randomUUID` fallback when loaded on a non-secure stand-in host.

The patch is [`patches/@open-artifact__cli@0.20.0.patch`](../../../../patches/@open-artifact__cli@0.20.0.patch). The package is Apache-2.0. The modified upstream files start with a notice that Bottega changed them. To upgrade the package, re-create the patch against the new vendor bundle and keep the notices. Upgrade when a fix or a feature is needed; there is no waiting period beyond pnpm's 24-hour gate. Choose the target by its content, and leave out a version that changes ownership or the feedback path until that change is decided. Review this rule when the product is stable.

[PROTOCOL]: Update this header when making changes.
