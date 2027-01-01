// oxlint-disable effecttsgo/node-builtin-import -- standalone manual node:test script, no Effect runtime
/**
 * [INPUT]: A published test App, the isolated server database, and two Claude CLI fixtures.
 * [OUTPUT]: Scripted fake Claude provider instances for the manual mobile check.
 * [POS]: Provider fixtures for scripts/manual/mobile-m7.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

const defaultInstance = "m5AiDefault";
const overrideInstance = "m5AiOverride";

export const aiDeclaration = {
  functions: [
    {
      name: "summarize",
      description: "Summarize an expense.",
      prompt: "Summarize the expense: {{label}} · {{月份}} · {{cost-center}}",
      input: {
        type: "object",
        properties: {
          label: { type: "string", minLength: 1 },
          月份: { type: "string" },
          "cost-center": { type: "string" },
        },
        required: ["label", "月份", "cost-center"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          summary: { type: "string" },
          total: { type: "integer", exclusiveMinimum: 0 },
        },
        required: ["summary", "total"],
        additionalProperties: false,
      },
    },
  ],
};

export async function configureAi(home: string) {
  const providers = {};
  for (const [instance, displayName, summary] of [
    [defaultInstance, "AI default fixture", "Default summary"],
    [overrideInstance, "AI override fixture", "Override summary"],
  ] as const) {
    const binaryPath = NodePath.join(home, instance);
    const homePath = binaryPath + "-config";
    await NodeFSP.mkdir(homePath);
    await NodeFSP.writeFile(
      binaryPath,
      `#!${process.execPath}
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("2.1.100 (Claude Code)");
} else if (args.includes("--input-format") && args.includes("stream-json")) {
  const { createInterface } = await import("node:readline");
  for await (const line of createInterface({ input: process.stdin })) {
    const message = JSON.parse(line);
    if (message.type !== "control_request") continue;
    const { subtype } = message.request;
    const result = subtype === "initialize"
      ? { commands: [], agents: [], models: [], account: { tokenSource: "claude.ai", subscriptionType: "pro" } }
      : subtype === "get_settings" ? { effective: { env: { ANTHROPIC_BASE_URL: "" } }, sources: [] } : undefined;
    const response = result
      ? { subtype: "success", response: result }
      : { subtype: "error", error: "Unsupported fixture request" };
    console.log(JSON.stringify({ type: "control_response", response: { request_id: message.request_id, ...response } }));
  }
} else if (args.includes("--json-schema")) {
  let prompt = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) prompt += chunk;
  if (args[args.indexOf("--tools") + 1] !== "" || !process.cwd().includes("bottega-app-ai-") ||
      !prompt.startsWith("Summarize the expense: Coffee · 十一月 · Household")) process.exit(1);
  console.log(JSON.stringify({ structured_output: { summary: ${JSON.stringify(summary)}, total: 7 } }));
}
`,
      { mode: 0o700 },
    );
    Object.assign(providers, {
      [instance]: {
        driver: "claudeAgent",
        displayName,
        enabled: true,
        config: { binaryPath, homePath },
      },
    });
  }
  return providers;
}
