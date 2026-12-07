/**
 * [INPUT]: A Cloudflare Workers cron event and the census secrets.
 * [OUTPUT]: One aggregate sample in the Connect census dataset or a failed cron event.
 * [POS]: Scheduled entry point for the Connect census; it exposes no public fetch handler.
 * [PROTOCOL]: Update this header when making changes.
 */
import { runCensus } from "./connect-census.ts";

export default {
  async scheduled(_event, env) {
    if (!(await runCensus(env))) throw new Error("Connect census failed.");
  },
} satisfies ExportedHandler<Record<string, string | undefined>>;
