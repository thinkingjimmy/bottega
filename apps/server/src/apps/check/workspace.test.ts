/**
 * [INPUT]: A synthetic notes manifest and an offline project ZIP with a browser-driven exercise.
 * [OUTPUT]: Empty, writable, conflict, binary and fresh-check regression coverage.
 * [POS]: Verifies the checker without any live project, account, installer, or model.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import { WRITE_APP_ENTRY } from "../../bottega/installedApps/OfficialAppAllowlist.ts";
import { buildTestZip } from "../../bottega/installedApps/testZipHelper.ts";
import { makeCheckWorkspace } from "./workspace.ts";
import { checkProjectArchive } from "./installed.ts";

const notes = {
  id: "notes",
  name: "Notes",
  description: "A test",
  entry: "index.html",
  tables: [],
  version: 1,
  sdk: "1",
  projectFiles: { read: ["."], write: ["."] },
} as const;
it.effect(
  "isolates the two notes passes, root files, optimistic saves, permission checks and a new empty pass",
  () =>
    Effect.gen(function* () {
      for (const empty of [true, false, true]) {
        yield* Effect.gen(function* () {
          const files = (yield* makeCheckWorkspace(notes, empty))!;
          expect(files.context.write.length > 0).toBe(!empty);
          const result = yield* Effect.promise(async () => {
            const path = "README.md";
            const item = await files.dispatch("workspace.readText", { path });
            if (!("text" in item && "revision" in item)) throw new Error("missing synthetic note");
            expect(item.text).toContain("synthetic note");
            const input = { path, text: "Updated", expectedRevision: item.revision };
            const saved = await files.dispatch("workspace.writeText", input);
            expect(saved.status).toBe(empty ? "permission_denied" : "ok");
            if (!empty) {
              expect(
                await files.dispatch("workspace.writeText", { ...input, text: "Stale" }),
              ).toEqual({ status: "conflict" });
              expect(await files.dispatch("workspace.readText", { path })).toMatchObject({
                text: "Updated",
              });
            }
            return files.dispatch("workspace.list", { path: "." });
          });
          expect(result).toMatchObject({
            entries: expect.arrayContaining([expect.objectContaining({ path: "README.md" })]),
          });
        }).pipe(Effect.scoped);
      }
      const scoped = (yield* makeCheckWorkspace(
        { ...notes, projectFiles: { read: ["notes"], write: ["notes"] } },
        false,
      ))!;
      expect(yield* Effect.promise(() => scoped.dispatch("workspace.list", { path: "." }))).toEqual(
        { status: "permission_denied" },
      );
      expect(
        yield* Effect.promise(() =>
          scoped.dispatch("workspace.readText", { path: "notes/demo.md" }),
        ),
      ).toMatchObject({ status: "ok" });
    }),
);

it.live("runs the real SDK from a checked local archive on isolated files and records", (ctx) =>
  Effect.gen(function* () {
    const executable = (yield* HostProcess.Environment).T3CODE_TEST_HEADLESS_SHELL;
    if (!executable) return ctx.skip("Set T3CODE_TEST_HEADLESS_SHELL to run the browser check.");
    const policy = WRITE_APP_ENTRY.project!;
    const archiveBytes = buildTestZip([
      {
        name: "app.json",
        content: JSON.stringify({
          ...notes,
          id: "zhuanxie",
          ai: {
            functions: policy.functions.map((name) => ({
              name,
              access: "none",
              description: "Synthetic result",
              prompt: "Read {{text}}",
              input: { type: "object", properties: { text: { type: "string" } } },
              output: {
                type: "object",
                properties: { sample: { type: "string" } },
                required: ["sample"],
              },
            })),
          },
          tables: policy.tables.map((t) => t.name),
          schemaVersion: 1,
          minClientVersion: "0.1.0",
          supportedClients: ["desktop"],
          projectFiles: { read: ["."], write: ["content/zh", "public/images/websites"] },
        }),
      },
      {
        name: "base-schema.json",
        content: JSON.stringify({ version: 1, tables: policy.tables }),
      },
      {
        name: "index.html",
        content:
          '<button id="save" disabled>Save</button><output></output><script src="./main.js"></script>',
      },
      {
        name: "main.js",
        content: `
      const save=document.querySelector("button"),out=document.querySelector("output");
      const {workspace,db}=bottega;
      const path="content/zh/demo.mdx", table="zhuanxie_drafts";
      async function run(){
        const ctx=await bottega.init();
        const initial=await workspace.readText({path});
        if(initial.status!=="ok"||!initial.text.includes("synthetic")) throw Error("read");
        if(workspace.canWrite({operation:"writeText",path:"package.json"}))throw Error("configuration allowed");
        const rows=await db.records({table,operation:"get",args:{key:path}});
        if(rows.records.length)throw Error("not empty");
        if(!ctx.workspace.write.length){out.textContent="View only";return}
        save.disabled=false;
        save.onclick=async()=>{
          const req={path,expectedRevision:initial.revision,text:"Saved"};
          const first=await workspace.writeText(req);
          if(first.status!=="ok")throw Error("save "+first.status);
          if((await workspace.writeText({...req,text:"Late"})).status!=="conflict")throw Error("conflict");
          await db.records({table,operation:"put",args:{key:path,expectedRevision:null,values:{text:"draft",base_revision:first.revision,eol:"lf",updated_at:"today"}}});
          const copy=await db.records({table,operation:"get",args:{key:path}});
          if(copy.records[0]?.values.text!=="draft")throw Error("draft");
          const sample=await workspace.readBlob({path:"public/images/websites/example.png"});
          const blob=new Blob([sample.blob,new Uint8Array(200000)],{type:"image/png"});
          const image={path:"public/images/websites/new.png",blob};
          const created=await workspace.createBlob(image);
          if(created.status!=="ok")throw Error("create "+created.status);
          if((await workspace.createBlob(image)).status!=="already_exists")throw Error("duplicate");
          if((await workspace.readBlob({path:image.path})).size!==blob.size)throw Error("read back");
          for(const name of ["proofread","internal_links","optimize","expand"]){
            if(!bottega.ai.configuration(name))throw Error("missing model version");
            const response=await bottega.ai.call(name,{text:"sample"});
            if(!response.result?.sample)throw Error("missing synthetic result");
          }
          out.textContent="Saved";
        };
      }
      run();`,
      },
    ]);
    const report = yield* checkProjectArchive({
      archiveBytes,
      allowlistEntry: WRITE_APP_ENTRY,
      executable,
      noSandbox: false,
      steps: [
        { do: "click", selector: "#save" },
        { do: "expect", selector: "output", text: "Saved" },
      ],
    });
    expect(report.findings).toEqual([]);
    expect(report.shots.map((shot) => shot.state)).toEqual(["empty", "populated", "after-steps"]);
  }).pipe(Effect.provide(NodeServices.layer)),
);
