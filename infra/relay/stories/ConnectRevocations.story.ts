/**
 * [INPUT]: Real relay HTTP handlers, migrated PGlite, simulated account tokens and linked hosts.
 * [OUTPUT]: Delivery, ordering, account cleanup and compatibility across independent requests.
 * [POS]: Connect revocations at the account and environment boundaries.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "@effect/vitest";
import { ConnectRevocationProgress, ConnectRevocationSnapshot } from "@t3tools/contracts/bottega";
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { outstanding, revocations } from "../src/bottega/revocationSchema.ts";
import * as Story from "../testkit/story/Story.ts";

const isSnapshot = Schema.is(ConnectRevocationSnapshot);
const readSnapshot = Schema.decodeUnknownSync(ConnectRevocationSnapshot);
const readProgress = Schema.decodeUnknownSync(ConnectRevocationProgress);
const user = Story.User.ref("user_owner");
const other = Story.User.ref("user_other");
const laptop = Story.Host.ref("env-laptop");
const mini = Story.Host.ref("env-mini");
const target = { proofKeyThumbprint: "phone", signInId: "first" };

const post = (state: Story.StoryState, token: string, path: string, body: unknown) =>
  state.http("POST", path, {
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

it.effect(
  "keeps each host pending until its own receipt, including a missed notification and a lost reply",
  () =>
    Story.make({ name: "connect-revocations" })(
      Story.User.exists(user),
      Story.User.exists(other),
      Story.User.link(user, laptop),
      Story.User.link(user, mini),
      Story.Host.respondWith(laptop, {}),
      Story.do("sign out, disconnect the sender, then check and retry as each host", (state) =>
        Effect.gen(function* () {
          const submit = (signInId = target.signInId, caller = user) =>
            post(state, state.ensureUser(caller).sessionToken, "/v1/connect-revocations", {
              userId: user.userId,
              target: { ...target, signInId },
            });
          const host = (computer: Story.HostRef, op: string, body: object, by = computer) =>
            post(
              state,
              state.getLinkedHost(by).environmentCredential,
              `/v1/environments/${computer.id}/revocations/${op}`,
              { userId: user.userId, ...body },
            );
          const check = (computer: Story.HostRef, version: number | null) =>
            host(computer, "check", { version }).pipe(Effect.map((r) => readSnapshot(r.body)));
          const ack = (computer: Story.HostRef, version: number, applied = true) =>
            host(computer, "ack", { version, applied });
          expect((yield* submit("first", other)).status).toBe(401);
          expect(yield* check(laptop, null)).toMatchObject({
            version: 0,
            complete: true,
            unchanged: false,
            count: 0,
          });
          expect(yield* check(laptop, 0)).toMatchObject({ unchanged: true });
          const accepted = yield* submit();
          expect(accepted.status).toBe(200);
          expect(accepted.body).toMatchObject({ version: 1, count: 2 });
          expect((yield* submit()).body).toEqual(accepted.body);
          const incomplete = yield* post(
            state,
            state.ensureUser(user).sessionToken,
            "/v1/connect-revocations",
            {
              userId: user.userId,
              target,
              expectedHosts: [mini.id, "unknown-host"],
            },
          );
          expect(incomplete.body).toMatchObject({ unverifiedHosts: ["unknown-host"], count: 2 });
          expect((yield* host(mini, "ack", { version: 1, applied: true }, laptop)).status).toBe(
            401,
          );
          expect((yield* host(mini, "check", { version: null, userId: other.userId })).status).toBe(
            401,
          );
          expect((yield* ack(laptop, 1, false)).body).toMatchObject({ acknowledged: false });
          expect((yield* check(laptop, 1)).records).toEqual([{ ...target, version: 1 }]);
          expect((yield* ack(laptop, 1)).body).toEqual({ version: 1, acknowledged: true });
          yield* ack(laptop, 1, false);
          expect((yield* submit()).body).toMatchObject({
            version: 1,
            pending: [{ environmentId: mini.id, status: "pending" }],
          });
          expect((yield* submit("second")).body).toMatchObject({ version: 2, count: 2 });
          const snapshot = yield* check(mini, null);
          expect(snapshot.records.map((r) => r.signInId)).toEqual(["first", "second"]);
          expect(
            isSnapshot({
              ...snapshot,
              records: snapshot.records.slice(1),
            }),
          ).toBe(false);
          expect(isSnapshot({ ...snapshot, unchanged: true })).toBe(false);
          yield* ack(mini, 2);
          expect((yield* check(mini, 2)).records).toEqual([{ ...target, version: 1 }]);
          yield* ack(mini, 1);
          expect((yield* ack(mini, 1)).body).toEqual({ version: 1, acknowledged: true });
          expect(yield* check(mini, 2)).toMatchObject({
            complete: true,
            unchanged: true,
            count: 0,
          });
          expect((yield* submit()).body).toMatchObject({ version: 1, count: 0 });
          expect((yield* submit("second")).body).toMatchObject({ version: 2, count: 1 });
        }),
      ),
    ),
);

it.effect(
  "wakes an older host without taking its 2xx for confirmation and isolates a later login on the same key",
  () => {
    const phone = Story.Dpop.ref("phone");
    const signIn = (sid: string) =>
      Story.do("issue a new login on the same device", (state) => {
        const token = state.ensureUser(user).sessionToken;
        const tokens = state.ctx.identity.sessionTokens;
        const claims = { ...tokens.get(token), sid };
        tokens.set(token, claims);
        state.ensureDpop(phone).accessTokens.clear();
      });
    const proofs: Array<Record<string, unknown>> = [];
    return Story.make({ name: "mixed-versions" })(
      Story.User.exists(user),
      Story.User.link(user, laptop),
      Story.User.link(user, mini),
      Story.Host.respondWith(laptop, {}),
      Story.do("inspect signed wakeups and mint claims", (state) => {
        const hostname = state.getLinkedHost(laptop).hostname;
        const original = state.ctx.http.hostResponders.get(hostname)!;
        state.ctx.http.hostResponders.set(hostname, (req, raw) => {
          const proof = (JSON.parse(req.bodyText) as { proof: string }).proof;
          proofs.push(JSON.parse(Buffer.from(proof.split(".")[1]!, "base64url").toString()));
          return original(req, raw);
        });
      }),
      signIn("old"),
      Story.User.connect(user, laptop, { dpop: phone }),
      Story.ok(),
      Story.do("exclude the target computer and keep the older host pending", (state) =>
        Effect.gen(function* () {
          const targetLogin = {
            proofKeyThumbprint: state.ensureDpop(phone).key.thumbprint,
            environmentId: mini.id,
            signInId: connectSignInId("old"),
          };
          const submit = () =>
            post(state, state.ensureUser(user).sessionToken, "/v1/connect-revocations", {
              userId: user.userId,
              target: targetLogin,
            });
          expect((yield* submit()).body).toMatchObject({
            count: 1,
            pending: [{ environmentId: laptop.id }],
          });
          expect(proofs.at(-1)).toMatchObject({
            scope: ["environment:check-state"],
            revocationVersion: 1,
          });
          expect((yield* submit()).body).toMatchObject({ version: 1, count: 1 });
        }),
      ),
      Story.User.connect(user, laptop, { dpop: phone }),
      Story.status(401),
      Story.User.exchangeDpop(user, { dpop: phone }),
      Story.status(401),
      signIn("new"),
      Story.User.connect(user, laptop, { dpop: phone }),
      Story.ok(),
      Story.do("the mint carries only the new opaque login", () => {
        expect(proofs.at(-1)).toMatchObject({ signInId: connectSignInId("new") });
        expect(proofs.at(-1)).not.toHaveProperty("sid");
      }),
    );
  },
);

it.effect(
  "coalesces simultaneous retries and erases only the deleted account's undelivered records",
  () => {
    const submit = (state: Story.StoryState, owner: Story.UserRef, signInId: string) =>
      post(state, state.ensureUser(owner).sessionToken, "/v1/connect-revocations", {
        userId: owner.userId,
        target: { ...target, signInId },
      });
    return Story.make({ name: "sign-out-account-cleanup" })(
      Story.User.link(user, laptop),
      Story.User.link(other, mini),
      Story.do("two devices submit the same sign-out while another login is revoked", (state) =>
        Effect.gen(function* () {
          const [first, retry, next] = yield* Effect.all(
            [
              submit(state, user, "first"),
              submit(state, user, "first"),
              submit(state, user, "next"),
            ],
            { concurrency: "unbounded" },
          );
          expect(readProgress(first.body)).toEqual(readProgress(retry.body));
          expect(
            [readProgress(first.body).version, readProgress(next.body).version].toSorted(),
          ).toEqual([1, 2]);
          expect(readProgress((yield* submit(state, other, "first")).body)).toMatchObject({
            version: 1,
            count: 1,
            pending: [{ environmentId: mini.id }],
          });
        }),
      ),
      Story.Webhook.clerk({ type: "user.deleted", data: { id: user.userId, deleted: true } }),
      Story.ok(),
      Story.cron(),
      Story.do(
        "a late retry cannot recreate the deleted account or release another host",
        (state) =>
          Effect.gen(function* () {
            expect((yield* submit(state, user, "first")).status).toBe(401);
            const records = yield* Effect.promise(() => state.ctx.db.select().from(revocations));
            const receipts = yield* Effect.promise(() => state.ctx.db.select().from(outstanding));
            expect(records.map((row) => row.userId)).toEqual([other.userId]);
            expect(receipts.map((row) => row.environmentId)).toEqual([mini.id]);
          }),
      ),
    );
  },
);

it.effect("does not unlink a newer login when a sign-out is retried", () => {
  const proofKeyThumbprint = "a".repeat(43);
  const link = (sid: string) => [
    Story.do("switch session", (state) => {
      const token = state.ensureUser(user).sessionToken;
      const tokens = state.ctx.identity.sessionTokens;
      const claims = { ...tokens.get(token), sid };
      tokens.set(token, claims);
    }),
    ...Story.User.link(user, mini, { deviceId: proofKeyThumbprint }),
  ];
  const remove = (sid: string, status: string) =>
    Story.do("only remove the link made by this sign-in", (state) =>
      Effect.gen(function* () {
        const result = yield* post(
          state,
          state.ensureUser(user).sessionToken,
          "/v1/connect-revocations",
          {
            userId: user.userId,
            target: { environmentId: mini.id, proofKeyThumbprint, signInId: connectSignInId(sid) },
            removeLink: true,
          },
        );
        expect(result.body).toMatchObject({ count: 0, linkStatus: status });
      }),
    );
  return Story.make({ name: "guarded-unlink" })(
    Story.User.exists(user),
    link("old"),
    link("new"),
    remove("old", "replaced"),
    remove("new", "removed"),
    remove("new", "removed"),
  );
});
