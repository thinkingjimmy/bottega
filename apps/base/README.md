# Base App

> L2 | Parent [Bottega README](../../README.md)

Base is a React and Vite App that runs in Bottega's App sandbox. It reads SQLite through the injected SDK. Build it with `pnpm --filter @bottega/base run build`. The dev runner builds it before starting the host. The server build copies the static files into its client assets.

- `index.html`: App entry. The host injects its runtime at this URL.
- `vite.config.ts`: React, Tailwind, relative assets, stable deferred view entries, and the packaged MIT notice.
- `package.json`, `tsconfig.json`: Build and TypeScript workspace settings.
- [`src/`](./src/): The Base UI, SQLite adapter, and ported components.
- [`app.json`](./public/app.json): The built-in App manifest.
- [`PROVENANCE.md`](./PROVENANCE.md), [`LICENSE`](./LICENSE): Where the reused code came from, and its MIT notice.

[PROTOCOL]: Update this header when making changes.
