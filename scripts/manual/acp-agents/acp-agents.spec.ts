// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalFetch:off cryptoRandomUUID:off processEnv:off childProcess:off -- standalone manual node:test script, no Effect runtime
/**
 * [INPUT]: Chromium and locally installed ACP agents in an isolated Bottega home.
 * [OUTPUT]: Per-agent ACP results with web screenshots and a report.json.
 * [POS]: Opt-in local end-to-end proof that real ACP agents run through the Bottega stack.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeAssert from "node:assert/strict";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";
import { chromium, type Page } from "playwright";
import { exec, openProjectChat, openWorkspace, startStack } from "./support.ts";

const root = NodePath.join(import.meta.dirname, "..", "..", "..");
const reports = NodePath.join(import.meta.dirname, "reports", "acp");
const projectName = "ACP workspace";
const PROMPT = "Reply with exactly: ACP_OK";

interface AcpAgent {
  readonly instanceId: string;
  readonly displayName: string;
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly versionArgs?: ReadonlyArray<string>;
  /** Searched in the model picker when set; otherwise the first option is used. */
  readonly model?: string;
}

const AGENTS: AcpAgent[] = [
  {
    instanceId: "acpKimi",
    displayName: "Kimi (ACP)",
    command: NodePath.join(NodeOS.homedir(), ".kimi-code/bin/kimi"),
    args: ["acp"],
    versionArgs: ["--version"],
  },
  {
    instanceId: "acpOpenCode",
    displayName: "OpenCode (ACP)",
    command: NodePath.join(NodeOS.homedir(), ".opencode/bin/opencode"),
    args: ["acp"],
    versionArgs: ["--version"],
    model: process.env.BOTTEGA_ACP_OPENCODE_MODEL || "Big Pickle",
  },
];

if (process.env.DEEPSEEK_API_KEY) {
  AGENTS.push({
    instanceId: "acpDeepseek",
    displayName: "DeepSeek Harness (ACP)",
    command: "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh",
    args: ["--profile", "acp"],
    versionArgs: ["--version"],
  });
}

async function agentVersion(agent: AcpAgent): Promise<string | undefined> {
  if (!agent.versionArgs) return undefined;
  try {
    const { stdout } = await exec(agent.command, [...agent.versionArgs], { timeout: 15_000 });
    return stdout.trim().split("\n")[0] || undefined;
  } catch {
    return undefined;
  }
}

/** Selects the provider in the picker, searches the agent's model when set, and picks it. */
async function selectProviderModel(page: Page, agent: AcpAgent) {
  const trigger = page.locator('[data-chat-provider-model-picker="true"]');
  await trigger.click();
  const search = page.getByPlaceholder("Search models...");
  await search.waitFor();
  await page
    .locator(`[data-model-picker-sidebar] [aria-label="${agent.displayName}"]`)
    .first()
    .click();
  const options = page
    .getByRole("listbox")
    .getByRole("option")
    .filter({ hasText: agent.displayName });
  if (agent.model) {
    await search.fill(agent.model);
    try {
      await options.first().waitFor({ timeout: 15_000 });
    } catch (cause) {
      await search.fill("");
      const labels = (await options.allTextContents())
        .map((label) => label.replace(/\s+/g, " ").trim())
        .slice(0, 40);
      throw new Error(
        `No model option matching "${agent.model}" for ${agent.displayName}. Visible options: ${labels.join(" | ") || "(none)"}`,
        { cause },
      );
    }
  } else {
    await options.first().waitFor({ timeout: 120_000 });
  }
  await options.first().click();
  if (await search.isVisible()) {
    await page.keyboard.press("Escape");
  }
  return (await trigger.innerText()).replace(/\s+/g, " ").trim();
}

NodeTest.test("Bottega real ACP agents", async () => {
  await NodeFSP.mkdir(reports, { recursive: true });
  for (const agent of AGENTS) {
    NodeAssert.ok(
      NodeFS.existsSync(agent.command),
      `ACP agent binary missing: ${agent.command}. Install and log in to ${agent.displayName} before running this test.`,
    );
  }
  const versions = new Map<string, string | undefined>();
  for (const agent of AGENTS) versions.set(agent.instanceId, await agentVersion(agent));

  const home = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-acp-e2e-"));
  const project = NodePath.join(home, projectName);
  await NodeFSP.mkdir(project, { recursive: true });
  await exec("git", ["init", "--initial-branch=main", project]);
  await NodeFSP.writeFile(NodePath.join(project, "notes.txt"), "ACP acceptance workspace\n");
  await exec("git", ["add", "notes.txt"], { cwd: project });
  await exec(
    "git",
    [
      "-c",
      "user.name=ACP",
      "-c",
      "user.email=acp@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "Create test workspace",
    ],
    { cwd: project },
  );

  // Seed the ACP Registry provider instances before the server first reads settings.
  const userdata = NodePath.join(home, "userdata");
  await NodeFSP.mkdir(userdata, { recursive: true });
  const providerInstances = Object.fromEntries(
    AGENTS.map((agent) => [
      agent.instanceId,
      {
        driver: "acpRegistry",
        displayName: agent.displayName,
        enabled: true,
        config: {
          source: "local",
          commandPath: agent.command,
          commandArgs: [...agent.args],
          enabled: true,
        },
      },
    ]),
  );
  await NodeFSP.writeFile(
    NodePath.join(userdata, "settings.json"),
    `${JSON.stringify({ providerInstances }, null, 2)}\n`,
  );

  const stack = startStack(home);
  const results: Array<{
    instanceId: string;
    command: string;
    agentVersion?: string | undefined;
    status: "passed" | "failed";
    model?: string;
    reply?: string;
    error?: string;
  }> = [];
  const failures: string[] = [];
  let error: string | undefined;
  try {
    const pairing = await stack.pairing;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({
        locale: "en-US",
        viewport: { width: 1440, height: 900 },
      });
      page.on("pageerror", (error) => console.error(error.message));
      const cli = (...args: string[]) =>
        exec(
          process.execPath,
          [NodePath.join(root, "apps/server/src/bin.ts"), ...args, "--base-dir", home],
          { cwd: root },
        );
      // With a project registered the current onboarding opens the workspace directly;
      // without one it shows first-run setup, which has no Start button to skip it with.
      await cli("project", "add", project);
      await openWorkspace(page, pairing);

      for (const agent of AGENTS) {
        const result: (typeof results)[number] = {
          instanceId: agent.instanceId,
          command: `${agent.command} ${agent.args.join(" ")}`,
          status: "passed",
          ...(versions.get(agent.instanceId)
            ? { agentVersion: versions.get(agent.instanceId) }
            : {}),
        };
        results.push(result);
        try {
          await openProjectChat(page, pairing.origin, projectName);
          result.model = await selectProviderModel(page, agent);
          const composer = page.getByRole("textbox", { name: "Message" });
          await composer.waitFor();
          await composer.click();
          await composer.pressSequentially(PROMPT);
          await page.getByRole("button", { name: "Submit message" }).click();
          const reply = page
            .locator('[data-message-role="assistant"]')
            .filter({ hasText: "ACP_OK" })
            .last();
          const providerError = page
            .locator("[data-timeline-row-id]")
            .filter({ hasText: "Provider error" })
            .first();
          await reply.or(providerError).first().waitFor({ timeout: 180_000 });
          if (await providerError.count()) {
            const detail = (await providerError.innerText()).replace(/\s+/g, " ").trim();
            throw new Error(`Provider error in thread: ${detail}`);
          }
          await page
            .getByRole("button", { name: "Stop generation" })
            .waitFor({ state: "detached", timeout: 180_000 });
          result.reply =
            (await reply.innerText())
              .split("\n")
              .find((line) => line.includes("ACP_OK"))
              ?.trim() ?? (await reply.innerText()).trim();
          await page.screenshot({
            path: NodePath.join(reports, `${agent.instanceId}.png`),
            animations: "disabled",
            fullPage: true,
          });
        } catch (cause) {
          result.status = "failed";
          const detail = cause instanceof Error ? cause.message : String(cause);
          const body = await page
            .locator("body")
            .innerText()
            .catch(() => "");
          result.error = `${detail}\nUI: ${body.slice(0, 600)}\nServer log tail:\n${stack.output.slice(-15).join("\n")}`;
          failures.push(`${agent.displayName}: ${detail}`);
          await page
            .screenshot({ path: NodePath.join(reports, `${agent.instanceId}-failure.png`) })
            .catch(() => undefined);
        }
      }
    } finally {
      await browser.close();
    }
  } catch (cause) {
    error = (cause instanceof Error ? cause.message : String(cause)).replace(
      /#token=[^\s"')]+/g,
      "#token=[redacted]",
    );
    throw cause;
  } finally {
    await stack.close();
    await NodeFSP.rm(home, { recursive: true, force: true });
    await NodeFSP.writeFile(
      NodePath.join(reports, "report.json"),
      JSON.stringify(
        {
          milestone: "ACP agents",
          status: error || failures.length > 0 ? "failed" : "passed",
          prompt: PROMPT,
          agents: results,
          error,
        },
        null,
        2,
      ) + "\n",
    );
  }
  if (failures.length > 0) {
    throw new Error(`ACP agent runs failed:\n${failures.join("\n")}`);
  }
});
