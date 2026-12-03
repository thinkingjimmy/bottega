# Client Runtime

Shared client behavior for web and mobile. Public APIs are organized by package
subpath. The package intentionally has no root export.

## Public subpaths

| Subpath               | Responsibility                                                     |
| --------------------- | ------------------------------------------------------------------ |
| `authorization`       | Bearer and DPoP authorization plus token persistence contracts     |
| `bottega/app-bridge`  | Document-scoped App messages, permissions, and subscriptions       |
| `bottega/app-rpc`     | App queries and RPC commands shared by web and mobile              |
| `connection`          | Targets, catalog, supervision, retries, registry, and onboarding   |
| `environment`         | Environment identity, descriptors, endpoints, and scoped keys      |
| `errors`              | Shared client error inspection                                     |
| `operations`          | Multi-step application workflows                                   |
| `operations/projects` | Multi-step project creation workflows                              |
| `platform`            | Platform capability and persistence service contracts              |
| `relay`               | Managed relay API and environment discovery                        |
| `rpc`                 | HTTP/RPC clients, protocol, sessions, and subscriptions            |
| `state/<domain>`      | Focused shared state, retention, reducers, and Atom constructors   |
| `user-message`        | User attribution, artifact titles and feedback, and clipboard text |
| `voice-input`         | Recording lifecycle, transcription contracts, and draft insertion  |

Both clients use `work-log/presentation` for tool summaries, activity labels, standalone thought headings, and compaction visibility in folded turns.

Both clients use [`work-log/notice`](./src/work-log/notices/presentation.ts) for the status, summary, and original details of timeline notices.

`work-log/user-input` formats saved question previews and builds expanded history. It uses the same option value matching as `state/pending-user-input`.

`work-log/command-label` supplies both concise command previews and the complete display text. `state/thread-execution` identifies background commands from earlier turns and supplies their labels and native stop targets to both clients.

## Dependency direction

Platform applications provide `platform` services. `connection` composes those
capabilities with `authorization`, `relay`, and `rpc` to supervise environment
sessions. Independent `state` modules consume the connection registry and expose
focused state or Atom constructors to application-owned runtimes.

The `voice-input` controller accepts capture callbacks and a selected `VoiceTranscriber`.
Preparation binds transcription to its implementation and resolved locale; one cancellation
signal covers both operations. Applications provide recorder events, permissions, native
transcription implementations, and presentation.

Web and mobile share browser preview input and rendering through
`preview/server-browser-stream`. The client and host use the same text frame limit.

Applications should import the narrowest relevant subpath. There is no broad
`state` export: use domain paths such as `state/shell`, `state/threads`,
`state/terminal`, or `state/vcs`. Subpath indices and explicitly exported domain
files are public API boundaries; all other files remain implementation details.

`bottega/composer-slash-menu` supplies the categories and built-in shortcuts for web and mobile.

[PROTOCOL]: Update this header when making changes.
