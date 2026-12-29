/**
 * [INPUT]: A Base document, a renewable asset grant and an interruptible host connection.
 * [OUTPUT]: Checks iframe continuity, replacement and reauthorization after unmount.
 * [POS]: Web and desktop host coverage for the sandbox lifecycle.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { BaseCatalog, BaseClientCommand } from "@t3tools/contracts/bottega";
import { BaseProblem, type BaseEndpoint } from "@t3tools/client-runtime/bottega/base-access";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, fakeTimers, render } from "../../../test/render";
import { generateBaseKeys, identifyBase } from "@t3tools/shared/bottega/baseEnvelope";
import { useBaseDocument } from "./useBaseDocument";

it("keeps the mounted Base across renewal but waits for fresh authorization after disconnect", async () => {
  const environmentId = EnvironmentId.make("library");
  const projectId = ProjectId.make("books");
  let now = 0;
  const resume = Promise.withResolvers<void>();
  let enrolled = false;
  let mounts = 0;
  let version = "first";
  const endpoint: BaseEndpoint = {
    identity: await identifyBase(environmentId, await generateBaseKeys()),
    profile: "reader",
    scopes: [],
    routes: [],
    call: async <T,>(cmd: BaseClientCommand) => {
      if (cmd.op === "describe")
        return {
          source: {
            environmentId,
            target: { kind: "project", projectId },
            generation: 1,
            sourceId: "shelf",
          },
          tables: [
            { id: "authors", name: "Authors", version, fields: [], events: false, editable: false },
            { id: "titles", name: "Titles", version, fields: [], events: false, editable: false },
          ],
          label: "Library",
          timeZone: "UTC",
          snapshot: String(mounts),
          keepDays: null,
        } satisfies BaseCatalog as T;
      if (cmd.op !== "openBaseView") throw new Error(cmd.op);
      mounts++;
      if (mounts === 4) await resume.promise;
      if (mounts > 4) throw new Error("Access revoked");
      return { entryUrl: "about:blank#grant-" + mounts, expiresAt: now + 300_000 } as T;
    },
  };
  const connect = async (_id: EnvironmentId, code?: string) => {
    if (enrolled && code) throw new BaseProblem({ code: "denied" });
    if (code === "device-code") enrolled = true;
    if (!enrolled) throw new BaseProblem({ code: "verify" });
    return endpoint;
  };
  function Host({ url, choice }: { url: string | null; choice?: string }) {
    const { loaded, error, reload } = useBaseDocument({
      host: url,
      environmentId,
      projectId,
      choice,
      connect,
    });
    if (error === "verify")
      return (
        <button type="button" onClick={() => reload("device-code")}>
          Verify
        </button>
      );
    if (loaded && !choice) return <span>{loaded.catalog.tables.length} tables</span>;
    const doc = loaded?.document;
    return doc && url ? (
      <iframe key={doc.key} src={doc.entry} title="Base" sandbox="allow-scripts" />
    ) : null;
  }
  using _timers = fakeTimers();
  vi.setSystemTime(now);
  await using screen = await render(<Host url={location.origin} />);
  await userEvent.click(screen.getByRole("button", { name: "Verify" }));
  await expect.element(screen.getByText("2 tables")).toBeVisible();
  await screen.rerender(<Host url={location.origin} choice="titles" />);
  const frame = () => screen.container.querySelector("iframe");
  const initial = frame();
  expect(initial?.src).toBe("about:blank#grant-1");
  const advance = (ms: number) =>
    act(async () => {
      now += ms;
      await vi.advanceTimersByTimeAsync(ms);
    });
  await advance(295_000);
  expect(mounts).toBe(2);
  expect(frame()).toBe(initial);
  expect(frame()?.src).toBe("about:blank#grant-1");
  version = "replacement";
  await advance(295_000);
  expect(frame()).not.toBe(initial);
  expect(frame()?.src).toBe("about:blank#grant-3");
  await screen.rerender(<Host url={null} choice="titles" />);
  expect(frame()).toBeNull();
  await advance(301_000);
  await screen.rerender(<Host url={location.origin} choice="titles" />);
  expect(mounts).toBe(4);
  expect(frame()).toBeNull();
  await act(() => resume.resolve());
  expect(frame()?.src).toBe("about:blank#grant-4");
  await advance(295_000);
  expect(frame()).toBeNull();
});
