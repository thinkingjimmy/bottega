/**
 * [INPUT]: Successive project manifest requests and per-project consent histories.
 * [OUTPUT]: Examples of narrow exceptions surviving scope expansion and rollback.
 * [POS]: Authoritative project directory policy before persistence or UI formatting.
 * [PROTOCOL]: Update this header when making changes.
 */
import { it, expect } from "vite-plus/test";
import { projectAccess, recordDecision } from "./ProjectAccess.ts";

const yes = (directory: string) => ({ directory, effect: "include" as const });
const no = (directory: string) => ({ directory, effect: "exclude" as const });
it("keeps the old child grant when the new parent is declined", () => {
  const files = { read: ["."], write: ["."] };
  const prior = {
    reads: ["."],
    writes: ["notes"],
    deniedReads: [],
    deniedWrites: [],
    viewOnly: false,
  };
  const update = projectAccess(files, prior);
  expect(update.write.pending).toEqual([yes("."), no("notes")]);
  const kept = recordDecision(prior, update, "decline");
  expect(projectAccess(files, kept).write).toEqual({ pending: [], effective: [yes("notes")] });
  expect(projectAccess({ read: ["."], write: ["notes-old"] }, kept).write.effective).toEqual([]);
  expect(projectAccess({ read: ["."], write: ["notes"] }, kept).write.effective).toEqual([
    yes("notes"),
  ]);
});
it("preserves an excluded child when the rest of its parent is approved", () => {
  const files = { read: ["."], write: ["."] };
  const prior = {
    reads: ["."],
    writes: [],
    deniedReads: ["notes/private"],
    deniedWrites: ["notes/raw"],
    viewOnly: false,
  };
  const update = projectAccess(files, prior);
  const accepted = recordDecision(prior, update, "allow");
  expect(projectAccess(files, accepted).write.effective).toEqual([
    yes("."),
    no("notes/private"),
    no("notes/raw"),
  ]);
  expect(projectAccess(files, accepted).read.effective).toEqual([yes("."), no("notes/private")]);
});
it("only asks for writes inside the host ceiling and keeps view-only through read upgrades", () => {
  const files = { read: ["."], write: ["."] };
  expect(
    projectAccess(files, undefined, ["content/zh", "public/images/websites"]).write.pending,
  ).toEqual([yes("content/zh"), yes("public/images/websites")]);
  const before = {
    reads: ["notes"],
    writes: [],
    deniedReads: [],
    deniedWrites: [],
    viewOnly: true,
  };
  const next = recordDecision(before, projectAccess(files, before), "allow");
  expect(next.viewOnly).toBe(true);
  expect(projectAccess(files, next).write).toEqual({ effective: [], pending: [] });
});
