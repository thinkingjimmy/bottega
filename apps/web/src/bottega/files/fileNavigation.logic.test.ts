/**
 * [INPUT]: Nested project paths, navigation changes and partial directory listings.
 * [OUTPUT]: Coverage for history branching and disappearing folders.
 * [POS]: File panel navigation logic tests.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";
import { initialHistory, reachableDirectory, selectEntry, visit } from "./fileNavigation.logic";

it("replaces the file selection without discarding forward history until the next folder visit", () => {
  const source = visit(initialHistory, "src");
  const assets = visit(source, "src/assets");
  const back = { ...assets, index: 1 };
  const file = selectEntry(back, "src/main.ts", false);
  expect(file.locations[2]?.directory).toBe("src/assets");
  expect(file.locations[1]?.selected).toBe("src/main.ts");
  const root = visit(file, "");
  expect(root.locations.map((entry) => entry.directory)).toEqual(["", "src", ""]);
  expect(root.locations[2]?.selected).toBe("src");
});

it("waits for missing listings but returns to the nearest parent after removal or replacement", () => {
  const listings = new Map([["", [{ path: "src", kind: "directory" }]]]);
  expect(reachableDirectory("src/assets/icons", listings)).toBe("src/assets/icons");
  listings.set("src", [{ path: "src/assets", kind: "file" }]);
  expect(reachableDirectory("src/assets/icons", listings)).toBe("src");
  listings.set("", []);
  expect(reachableDirectory("src/assets/icons", listings)).toBe("");
});
