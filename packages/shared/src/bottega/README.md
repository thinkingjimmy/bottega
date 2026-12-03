# packages/shared/src/bottega/

> L2 | Parent: [Shared sources](../)

- `brand.ts`: Display names, deep-link schemes, MCP identity, source repository, and the T3 Code baseline version (`BOTTEGA_UPSTREAM_VERSION`).
- `feedbackIssue.ts`: Turns an agent feedback report that the user approved into the title, body, and link of a new GitHub issue in the Bottega repository. The report's text goes into code blocks, so GitHub renders nothing from it, and the link stays under GitHub's length limit. `feedbackIssue.test.ts` holds its failure cases.
- `mark.ts`: Vector geometry of the monochrome Bottega mark and Android launch colors and mark size.
- `theme.ts`: Bottega colors, default font names and stacks, radius scale, and the `index.html` color placeholder fill.
- `themeColors.ts`: `BOTTEGA_THEME_COLORS`, every theme role of the default theme, mixed from `theme.ts` the way `apps/web/src/index.css` mixes them. Mobile, HTML renders, theme previews, and the web theme tools read it.
- `tokens.css`: Standalone stylesheet for the shell and the App runtime. Regenerate with `pnpm run tokens:export`.
- [`sketch/`](./sketch/) defines editable drawing PNGs and their localized editor controls.
- [`sky/render.ts`](./sky/render.ts) renders the moving dot matrix for desktop setup and the website hero.

[PROTOCOL]: Update this header when making changes.
