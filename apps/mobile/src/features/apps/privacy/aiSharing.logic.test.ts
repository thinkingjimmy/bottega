/**
 * [INPUT]: A user's computer, model routes and saved choices.
 * [OUTPUT]: Regression coverage for data sharing boundaries.
 * [POS]: Mobile privacy decisions, before queueing and on delivery.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";
import {
  sharingScope,
  needsGitGeneration,
  resolveSharingTarget,
  createSharingGate,
  type SharingInput,
  type SharingGrant,
} from "./aiSharing.logic";

const input: SharingInput = {
  account: "one",
  computer: "work",
  label: "Work",
  selection: { instanceId: "oc", model: "openai/first" },
  providers: [
    {
      instanceId: "oc",
      driver: "opencode",
      displayName: "OpenCode",
      models: [
        { slug: "openai/first", name: "First", subProvider: "OpenAI" },
        { slug: "openai/second", name: "Second", subProvider: "OpenAI" },
        { slug: "other/third", name: "Third", subProvider: "Other" },
      ],
    },
  ],
};

function setup() {
  let saved: readonly SharingGrant[] = [];
  let index = 0;
  return createSharingGate({
    read: () => saved,
    write: (ids) => {
      saved = ids;
    },
    token: () => String(++index),
  });
}

describe("sharing with AI services", () => {
  it("a chat grant includes titles but a title-only grant never allows a chat", async () => {
    const gate = setup();
    const title = () => gate.scope({ ...input, purpose: "title" });
    const chat = () => gate.scope(input);
    expect(await gate.request(title, async () => true)).toBe(true);
    expect(gate.permits(chat())).toBe(false);
    gate.revoke(input.account);
    expect(await gate.request(chat, async () => true)).toBe(true);
    expect(gate.permits(title())).toBe(true);
    expect(gate.permits(gate.scope({ ...input, purpose: "feedback" }))).toBe(false);
  });

  it("never reuses a task grant for a same-named app in another project", async () => {
    const gate = setup();
    const app = (projectId: string) =>
      gate.scope({
        ...input,
        purpose: "appTask",
        app: { projectId, appId: "counter" },
      });
    expect(
      await gate.request(
        () => app("one"),
        async () => true,
      ),
    ).toBe(true);
    expect(gate.permits(app("one"))).toBe(true);
    expect(gate.permits(app("two"))).toBe(false);
  });

  it("only asks Git for generated text, including PRs after a handwritten commit", () => {
    expect(needsGitGeneration({ action: "push" })).toBe(false);
    expect(needsGitGeneration({ action: "commit_push", commitMessage: "Fix tests" })).toBe(false);
    expect(needsGitGeneration({ action: "commit", commitMessage: "  " })).toBe(true);
    expect(needsGitGeneration({ action: "commit_push_pr", commitMessage: "Fix tests" })).toBe(true);
    expect(needsGitGeneration({ action: "create_pr" })).toBe(true);
  });

  it("binds delivery to approved services without disclosing a local account or a grant token", async () => {
    const gate = setup();
    const read = () =>
      sharingScope({ ...input, helpers: [{ instanceId: "oc", model: "other/third" }] });
    expect(gate.approval(read())).toBeUndefined();
    await gate.request(read, async () => true);
    const approved = gate.approval(read());
    expect(approved?.helpers).toHaveLength(1);
    expect(approved?.service).not.toBe(approved?.helpers[0]);
    expect(JSON.stringify(approved)).not.toContain(input.account);
    expect(gate.approval(sharingScope({ ...input, purpose: "git" }))).toBeUndefined();
    gate.revoke(input.account);
    expect(gate.approval(read())).toBeUndefined();
  });

  it("keeps a refusal private, remembers a recipient and checks again before delivery", async () => {
    const gate = setup();
    let current = input;
    const read = () => sharingScope(current);
    expect(await gate.request(read, async () => false)).toBe(false);
    expect(gate.permits(read())).toBe(false);
    expect(await gate.request(read, async () => true)).toBe(true);
    const same = { ...input, selection: { instanceId: "oc", model: "openai/second" } };
    current = same;
    expect(await gate.request(read, async () => false)).toBe(true);
    const other = { instanceId: "oc", model: "other/third" };
    for (const change of [
      { account: "two" },
      { computer: "home" },
      { selection: other },
      { helpers: [other] },
      { selection: { ...other, instanceId: "unknown" } },
    ]) {
      expect(gate.permits(sharingScope({ ...input, ...change }))).toBe(false);
    }
    gate.revoke(input.account);
    expect(gate.permits(read())).toBe(false);
    expect(gate.permits(null)).toBe(false);
  });
  it("keeps project-specific helpers when a queued message selects a different chat model", () => {
    const projectId = ProjectId.make("work");
    const selection = { instanceId: ProviderInstanceId.make("oc"), model: "openai/second" };
    const request = {
      environmentId: EnvironmentId.make("computer"),
      threadId: ThreadId.make("existing"),
      modelSelection: selection,
    };
    const thread = { projectId, modelSelection: { ...selection, model: "openai/first" } };
    expect(resolveSharingTarget(request, () => thread)).toEqual({ projectId, selection });
    expect(resolveSharingTarget(request, () => null)).toBeNull();
  });
  it("does not revive an offline message after fresh permission", async () => {
    const gate = setup();
    const read = () => sharingScope(input);
    await gate.request(read, async () => true);
    const queued = gate.receipt(read());
    expect(queued).toBeTruthy();
    gate.revoke(input.account);
    expect(gate.receipt(read())).toBeUndefined();
    await gate.request(read, async () => true);
    expect(gate.receipt(read())).not.toEqual(queued);
  });
  it("rejects stale confirmation after a switch or withdrawal even with an open dialog", async () => {
    const gate = setup();
    let active = input;
    const read = () => sharingScope(active);
    expect(
      await gate.request(read, async () => {
        active = { ...input, computer: "new" };
        return true;
      }),
    ).toBe(false);
    expect(gate.permits(read())).toBe(false);
    expect(
      await gate.request(read, async () => {
        gate.revoke(active.account);
        return true;
      }),
    ).toBe(false);
    expect(gate.permits(read())).toBe(false);
  });
  it("identifies the gateway when OpenCode omits its own backend name", () => {
    const context = {
      ...input,
      selection: { instanceId: "oc", model: "opencode/deepseek-free" },
      providers: [
        {
          instanceId: "oc",
          driver: "opencode",
          displayName: "OpenCode",
          models: [{ slug: "opencode/deepseek-free", name: "DeepSeek Free" }],
        },
      ],
    };
    expect(sharingScope(context)?.services).toEqual(["OpenCode Zen · DeepSeek Free"]);
  });
  it("invalidates approval when the same instance switches gateways or cloud services", async () => {
    const gate = setup();
    const scope = (endpoint: string, type = "bedrock") =>
      sharingScope({
        ...input,
        providers: input.providers.map((service) => ({
          ...service,
          driver: "claudeAgent",
          displayName: "Work",
          auth: { endpoint, type },
        })),
      });
    const current = () => scope("https://one.example/path?secret=private");
    await gate.request(current, async () => true);
    expect(current()?.services.join()).toContain("https://one.example");
    expect(JSON.stringify(current())).not.toContain("private");
    expect(gate.permits(scope("https://two.example"))).toBe(false);
    expect(gate.permits(scope("https://one.example", "vertex"))).toBe(false);
    expect(sharingScope({ ...input, providers: [] })).toBeNull();
  });
});
