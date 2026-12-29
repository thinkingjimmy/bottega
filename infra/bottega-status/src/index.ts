/**
 * [INPUT]: The Worker bindings of wrangler.jsonc and the owner's address from the OWNER_EMAIL secret.
 * [OUTPUT]: The bottega-status Worker with the real clock, network and mail.
 * [POS]: Entry point of status.getbottega.app. Only this file imports from the Workers runtime.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-date, effecttsgo/global-timers, effecttsgo/crypto-random-uuid -- The status page is a small Worker without Effect, so that it stays up on its own.
import { EmailMessage } from "cloudflare:email";

import { probe } from "./checks.ts";
import type { Env, OwnerMail } from "./env.ts";
import { mimeMessage } from "./mime.ts";
import { createWorker } from "./worker.ts";

const MAIL_TIMEOUT_MS = 15_000;

/** Throws when the mail did not leave, so that nobody reads "we have been alerted". */
async function sendOwnerMail(env: Env, mail: OwnerMail): Promise<void> {
  if (env.OWNER_MAIL === undefined || !env.OWNER_EMAIL?.includes("@")) {
    throw new Error("no mail binding or no OWNER_EMAIL");
  }
  const raw = mimeMessage(
    { fromName: "Bottega 服务状态", from: env.MAIL_FROM, to: env.OWNER_EMAIL, ...mail },
    new Date(),
    crypto.randomUUID(),
  );
  await Promise.race([
    env.OWNER_MAIL.send(new EmailMessage(env.MAIL_FROM, env.OWNER_EMAIL, raw)),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("the mail took too long")), MAIL_TIMEOUT_MS),
    ),
  ]);
}

export default createWorker((env) => ({
  now: () => Date.now(),
  probe,
  sendMail: (mail) => sendOwnerMail(env, mail),
}));
