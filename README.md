# Bottega

**One workspace for your AI agents, and for the things they make.**

Bottega runs the coding agents you already use, side by side, on your own computer. What they produce does not stay buried in a chat: it becomes data, documents, and small apps that you keep and use again, with whichever agent you choose next.

[Website](https://www.getbottega.app) · [Privacy](docs/bottega/privacy.md) · [Releases](../../releases)

## What you can do with it

- **Bring the agents you already have.** Claude Code, Codex, Cursor, OpenCode, and any agent that speaks ACP run in one place, with your own accounts and the plans you already pay for. Start a task with one agent and continue it with another.
- **Keep your data in a Base.** Each project has its own database. Agents read and write it, and you browse it as a table, a list, a board, a gallery, a chart, or a map. The data stays when the conversation ends.
- **Turn a request into an App.** Describe what you need and an agent builds a small app on top of your data. Open it beside the chat, pin it, and change it by asking.
- **Work on more than code.** Documents, slides, spreadsheets, whiteboards, data reports, and design canvases open next to the conversation. Point at the part you want changed and tell the agent.
- **Check in from your phone.** Start a task, watch its progress, and approve a change from iOS or Android while the work runs on your computer.

## Made to be easy

You do not need to be a developer to use Bottega. The screens use plain words, the defaults work, and the developer tools (diffs, worktrees, pull requests, terminals) are there when you want them and out of the way when you do not.

## Private by design

- **No telemetry.** Bottega sends no usage events, crash reports, or identifiers to its maker. The code that would send them is not in this repository, so no setting can turn it on. [Privacy](docs/bottega/privacy.md) lists every request that leaves your computer and why.
- **Your files, on your computer.** Projects, chats, and data are stored in a folder that you can open, copy, and back up.
- **Your accounts.** Each agent runs through its own program with your login. Bottega does not sit between you and the provider.
- **Open source.** Read the code, build it yourself, or fork it.
- **End-to-end encryption for remote access: coming soon.** Today a connection through Bottega Connect is protected in transit. The next step encrypts it on your devices, so that the relay cannot read it.

## Get Bottega

Bottega is in early beta.

| Platform | Status                              |
| -------- | ----------------------------------- |
| macOS    | Apple silicon, signed and notarized |
| Windows  | x64                                 |
| Linux    | x64, AppImage and DEB               |
| iOS      | In testing                          |
| Android  | In testing                          |

Find the desktop installers on the [Releases](../../releases) page.

## Build from source

Use Node `26.13.1` and pnpm `12.14.0`.

```bash
nvm use
corepack enable pnpm
pnpm install --frozen-lockfile
pnpm run dev
```

Open the local pairing URL that the dev server prints. For the desktop app, run `pnpm run dev:desktop`.

Data is stored in `~/.bottega`. Set `BOTTEGA_HOME` to use another folder.

| Path                                      | Purpose                                          |
| ----------------------------------------- | ------------------------------------------------ |
| `apps/desktop`, `apps/web`, `apps/mobile` | Bottega clients                                  |
| `apps/base`                               | Base, the data workspace                         |
| `apps/server`                             | Agent providers, orchestration, and local server |
| `apps/website`                            | Website source                                   |
| `packages/`                               | Shared runtime, contracts, and provider adapters |
| `infra/relay/`                            | Remote connection relay                          |
| `docs/`                                   | Architecture, interfaces, and runbooks           |

[AGENTS.md](AGENTS.md) has the rules for working in this repository, for people and for agents. [UPSTREAM.md](UPSTREAM.md) records how Bottega follows T3 Code.

## License

Bottega's own code is licensed under [MIT](./LICENSE). Bundled components keep their own terms; the Canvas, Slides, and Design System editors keep the BaoCut Community License, so check them before commercial distribution or hosting. The license does not grant rights to the Bottega name or icons.

## Special thanks

Bottega stands on the work of people who chose to build in the open.

- **[T3 Code](https://github.com/pingdotgg/t3code)** is the foundation. Bottega is a hard fork of it: the desktop, web, and mobile architecture, the event-sourced orchestration engine, and the multi-provider runtime come from T3 Code. Thank you to Theo, Julius, and every T3 Code contributor.
- **[Open Artifact](https://github.com/JimLiu/open-artifact)** powers the editors for documents, slides, sheets, and canvases beside the chat. Thank you to JimLiu and the Open Artifact team.
- Thank you to every provider CLI team, open-source maintainer, and early user who files an issue.
