# Server

Node.js WebSocket server for the T3 Code app.

- [Project database](./src/projectDb/README.md) manages each project's SQLite database and records tables created by agents in their conversation.
- [Base tools](./src/mcp/toolkits/base/tools.ts) let an agent use the database of its thread's project.

The [App runtime](./src/apps/) serves published Apps and exposes their authenticated RPCs.

[Text generation](./src/textGeneration/TextGeneration.ts) runs model helpers and declared App AI functions.

[Provider runtime](./src/provider/) supplies shared launch settings and provider services.

[Built-in skills](./skills/) accompany the App and database tools.

[Composer skill projection](./src/skills/ComposerSkills.ts) attaches their instructions to provider turns.

[Open Artifact](./src/openArtifact/README.md) runs Design canvases beside their conversation.

[PROTOCOL]: Update this header when making changes.
