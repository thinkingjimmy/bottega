/**
 * [INPUT]: Resolved source links and saved App views.
 * [OUTPUT]: Ensures the displayed selection always matches the active query.
 * [POS]: Regression coverage for the shared embedded table toolbar.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";
import { viewDate } from "./independentView";

it("keeps the exact calendar dates from the answer when opening its source", () => {
  expect(viewDate({ start: "2026-01-30", end: "2026-01-30" })).toEqual({
    value: "fixed",
    label: "2026-01-30",
  });
  expect(viewDate({ start: "2026-01-27", end: "2026-01-30" })).toEqual({
    value: "fixed",
    label: "2026-01-27 – 2026-01-30",
  });
  expect(viewDate("today").value).toBe("today");
  expect(viewDate(undefined).value).toBe("all");
});
