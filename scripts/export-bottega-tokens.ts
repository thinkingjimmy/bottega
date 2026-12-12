/**
 * [INPUT]: The shared Bottega color, radius, spacing, and type scales.
 * [OUTPUT]: A standalone light and dark stylesheet for the shell and App runtime.
 * [POS]: Workspace design-token export.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- One-shot build tool that writes a checked-in stylesheet.
import * as NodeFS from "node:fs";
import { BOTTEGA_COLORS, BOTTEGA_RADII, BOTTEGA_TYPE } from "@t3tools/shared/bottega/theme";

const spaces = Object.fromEntries(
  Array.from({ length: 8 }, (_, index) => [`space-${index + 1}`, `${(index + 1) / 4}rem`]),
);

function declarations(tokens: Readonly<Record<string, string>>) {
  return Object.entries(tokens)
    .map(([key, value]) => `  --${key}: ${value};`)
    .join("\n");
}

function colors(mode: "light" | "dark") {
  return Object.fromEntries(
    Object.entries(BOTTEGA_COLORS[mode]).flatMap(([key, value]) => [
      [`bottega-${key}`, value],
      [key, `var(--bottega-${key})`],
    ]),
  );
}

const css = `/**
 * [INPUT]: theme.ts and scripts/export-bottega-tokens.ts.
 * [OUTPUT]: Bottega design tokens with light and dark variants.
 * [POS]: Shared stylesheet for the shell and the App runtime.
 * [PROTOCOL]: Update this header when making changes.
 */
:root {
  color-scheme: light;
${declarations(colors("light"))}
${declarations({
  ...BOTTEGA_TYPE,
  ...BOTTEGA_RADII,
  ...Object.fromEntries(
    Object.entries(BOTTEGA_RADII).map(([key, value]) => [`bottega-${key}`, value]),
  ),
  ...spaces,
})}
}

:root:is(.dark, [data-theme="dark"]) {
  color-scheme: dark;
${declarations(colors("dark"))}
}
`;

NodeFS.writeFileSync(new URL("../packages/shared/src/bottega/tokens.css", import.meta.url), css);
