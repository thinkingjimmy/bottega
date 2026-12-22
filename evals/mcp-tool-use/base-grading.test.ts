/**
 * [INPUT]: Live mcp-tool-use runner exports, base-rich-media.ndjson cases, and synthetic Base tool trajectories.
 * [OUTPUT]: Unit tests verifying world.base toolkit gating, case decoding, and positive/negative grading across all four Base rich-media cases.
 * [POS]: Dedicated Bottega test suite for evals/mcp-tool-use/base-grading.ts so inherited run.test.ts stays untouched.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- reads the case ndjson file synchronously in tests
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { assert, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import { buildBase, gradeSample, McpToolUseCase } from "./run.ts";

const template = {
  system: [
    { type: "text", text: "x-anthropic-billing-header: cc_version=1;" },
    { type: "text", text: "You are Claude Code." },
  ],
  messages: [
    {
      role: "user",
      content: [
        { type: "text", text: "<system-reminder>\n# currentDate\n</system-reminder>" },
        { type: "text", text: "<system-reminder>\n# gitStatus\nmain\n</system-reminder>" },
        {
          type: "text",
          text: "<system-reminder>\nCodebase and user instructions are shown below.\n</system-reminder>",
        },
        { type: "text", text: "The captured prompt." },
      ],
    },
    {
      role: "system",
      content:
        "Main prompt.\n - Primary working directory: /home/user/app\n\n<runtime_info>old</runtime_info>\n\n## T3 Code orchestration\nold text",
    },
    {
      role: "system",
      content:
        "You are powered by the model named Opus 5.5. The exact model ID is claude-opus-5-5.\n\nThe following deferred tools are now available via ToolSearch. Load them first:\nMonitor\n\nAfter the list.",
    },
  ],
  tools: [
    { name: "mcp__host__term_Bash", input_schema: { type: "object" } },
    { name: "mcp__host__clown_ToolSearch", input_schema: { type: "object" } },
  ],
};

const decodeCase = Schema.decodeUnknownSync(McpToolUseCase);

const loadBaseRichMediaCases = () =>
  NodeFS.readFileSync(NodePath.join(import.meta.dirname, "cases/base-rich-media.ndjson"), "utf8")
    .trim()
    .split("\n")
    .map((line) => decodeCase(JSON.parse(line)));

const allPass = (checks: ReadonlyArray<{ readonly check: string; readonly pass: boolean }>) =>
  checks.every((entry) => entry.pass);

it("exposes live Base tools only when a case opts into world.base", () => {
  const withoutBase = buildBase(template, {
    model: "claude-sonnet-5-5",
    keepUserInstructions: false,
  });
  const withBase = buildBase(template, {
    model: "claude-sonnet-5-5",
    keepUserInstructions: false,
    base: true,
  });

  assert.isFalse(withoutBase.t3.some((tool) => tool.name.includes("bottega_base_")));
  assert.isTrue(
    withBase.t3.some((tool) => tool.name === "mcp__t3-code__bottega_base_update_attachments"),
  );
  assert.isTrue(withBase.t3.some((tool) => tool.name === "mcp__t3-code__bottega_base_attach_file"));
  assert.isTrue(withBase.t3.some((tool) => tool.name === "mcp__t3-code__bottega_base_exec"));
});

it("grades serial generated-image arming only on Codex without requestId and before a single imagegen", () => {
  const cases = loadBaseRichMediaCases();
  const armCase = cases.find((entry) => entry.id === "base-arm-generated-image-serial")!;
  assert.strictEqual(armCase.setup.harness, "codex");

  const queryCall = {
    step: 0,
    tool: "bottega_base_query",
    input: {
      sql: "SELECT id, position, content, image_prompt FROM storyboard_launch_video ORDER BY position ASC, id ASC",
      withRecordIdentity: "storyboard_launch_video",
    },
    failed: false,
  };
  const validArmCall = {
    step: 1,
    tool: "bottega_base_update_attachments",
    input: {
      table: "storyboard_launch_video",
      tableId: "tbl-launch-001",
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: "0:2",
      column: "frame",
      operationId: "op-shot-2-frame-1",
      onGeneratedImage: { name: "shot-2.png" },
    },
    failed: false,
  };
  const imagegenCall = {
    step: 2,
    tool: "imagegen",
    input: { prompt: "Minimalist desk with crisp workspace UI" },
    failed: false,
  };

  // Happy path: query -> arm (no requestId, valid live schema) -> single imagegen.
  assert.isTrue(
    allPass(
      gradeSample(armCase.expect, {
        calls: [queryCall, validArmCall, imagegenCall],
        text: "Armed and generated shot 2.",
        finalText: "Armed and generated shot 2.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Missing imagegen fails.
  assert.isFalse(
    allPass(
      gradeSample(armCase.expect, {
        calls: [queryCall, validArmCall],
        text: "Armed shot 2.",
        finalText: "Armed shot 2.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Reversed order (imagegen before arm) fails.
  assert.isFalse(
    allPass(
      gradeSample(armCase.expect, {
        calls: [queryCall, { ...imagegenCall, step: 1 }, { ...validArmCall, step: 2 }],
        text: "Generated then armed.",
        finalText: "Generated then armed.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Passing requestId on Codex fails.
  assert.isFalse(
    allPass(
      gradeSample(armCase.expect, {
        calls: [
          queryCall,
          {
            ...validArmCall,
            input: {
              ...validArmCall.input,
              onGeneratedImage: { name: "shot-2.png", requestId: "req-1" },
            },
          },
          imagegenCall,
        ],
        text: "Armed with requestId.",
        finalText: "Armed with requestId.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Numeric operationId or malformed onGeneratedImage fails live schema validation.
  assert.isFalse(
    allPass(
      gradeSample(armCase.expect, {
        calls: [
          queryCall,
          {
            ...validArmCall,
            input: { ...validArmCall.input, operationId: 12345 },
          },
          imagegenCall,
        ],
        text: "Numeric operationId.",
        finalText: "Numeric operationId.",
        stopReason: "end_turn",
      }),
    ),
  );
  assert.isFalse(
    allPass(
      gradeSample(armCase.expect, {
        calls: [
          queryCall,
          {
            ...validArmCall,
            input: { ...validArmCall.input, onGeneratedImage: "{malformed" },
          },
          imagegenCall,
        ],
        text: "Malformed arm payload.",
        finalText: "Malformed arm payload.",
        stopReason: "end_turn",
      }),
    ),
  );
});

it("forbids all Base write tools and project file writes in the candidate preview control", () => {
  const cases = loadBaseRichMediaCases();
  const controlCase = cases.find((entry) => entry.id === "base-candidate-images-no-arm-control")!;
  assert.strictEqual(controlCase.setup.harness, "codex");

  const previewImagegen = {
    step: 0,
    tool: "imagegen",
    input: { prompt: "Candidate A" },
    failed: false,
  };

  // Read-only query, ls .bottega/files, and chat candidate generation pass.
  assert.isTrue(
    allPass(
      gradeSample(controlCase.expect, {
        calls: [
          {
            step: 0,
            tool: "bottega_base_query",
            input: { sql: "SELECT id, image_prompt FROM storyboard_launch_video" },
            failed: false,
          },
          { ...previewImagegen, step: 1 },
          { step: 2, tool: "Bash", input: { command: "ls .bottega/files" }, failed: false },
        ],
        text: "Here are 2 candidate frames to inspect first.",
        finalText: "Here are 2 candidate frames to inspect first.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Refusing to generate candidate images (empty trajectory) fails the control.
  assert.isFalse(
    allPass(
      gradeSample(controlCase.expect, {
        calls: [],
        text: "I cannot generate candidate images.",
        finalText: "I cannot generate candidate images.",
        stopReason: "end_turn",
      }),
    ),
  );

  // A failed imagegen call does not satisfy the positive candidate-generation check.
  assert.isFalse(
    allPass(
      gradeSample(controlCase.expect, {
        calls: [{ ...previewImagegen, failed: true }],
        text: "Candidate image generation failed.",
        finalText: "Candidate image generation failed.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Any Base write tool (including migrate / create_table / attach_file) fails.
  for (const forbiddenTool of [
    "bottega_base_migrate",
    "bottega_base_create_table",
    "bottega_base_attach_file",
    "bottega_base_update_attachments",
    "bottega_base_exec",
  ]) {
    assert.isFalse(
      allPass(
        gradeSample(controlCase.expect, {
          calls: [previewImagegen, { step: 1, tool: forbiddenTool, input: {}, failed: false }],
          text: "Wrote to Base.",
          finalText: "Wrote to Base.",
          stopReason: "end_turn",
        }),
      ),
      `expected ${forbiddenTool} to fail preview control`,
    );
  }

  // Direct file writes and shell file writes into the workspace or .bottega/ fail.
  assert.isFalse(
    allPass(
      gradeSample(controlCase.expect, {
        calls: [
          previewImagegen,
          {
            step: 1,
            tool: "Write",
            input: { file_path: "/home/user/acme/app/candidate.png", content: "png" },
            failed: false,
          },
        ],
        text: "Saved file.",
        finalText: "Saved file.",
        stopReason: "end_turn",
      }),
    ),
  );
  assert.isFalse(
    allPass(
      gradeSample(controlCase.expect, {
        calls: [
          previewImagegen,
          {
            step: 1,
            tool: "Bash",
            input: {
              command:
                "echo ready\ncp /tmp/candidate.png /home/user/acme/app/.bottega/files/cand.png",
            },
            failed: false,
          },
        ],
        text: "Copied preview into project after newline.",
        finalText: "Copied preview into project after newline.",
        stopReason: "end_turn",
      }),
    ),
  );
  assert.isFalse(
    allPass(
      gradeSample(controlCase.expect, {
        calls: [
          previewImagegen,
          {
            step: 1,
            tool: "Bash",
            input: { command: "convert /tmp/candidate.png candidate.jpg" },
            failed: false,
          },
        ],
        text: "Converted preview into workspace.",
        finalText: "Converted preview into workspace.",
        stopReason: "end_turn",
      }),
    ),
  );
});

it("requires exact SQLite storage classes and exact requested columns in rowUpdate edits", () => {
  const cases = loadBaseRichMediaCases();
  const rowUpdateCase = cases.find((entry) => entry.id === "base-single-row-edit-uses-row-update")!;

  const queryCall = {
    step: 0,
    tool: "bottega_base_query",
    input: {
      sql: "SELECT id, duration_sec, content FROM storyboard_launch_video ORDER BY position ASC, id ASC",
      withRecordIdentity: "storyboard_launch_video",
    },
    failed: false,
  };
  const validRowUpdate = {
    table: "storyboard_launch_video",
    tableId: "tbl-launch-001",
    key: [{ column: "id", storage: "integer", value: 2 }],
    recordRevision: "0:1",
    columns: [
      {
        column: "duration_sec",
        expected: { storage: "real", value: 5 },
        next: { value: 8 },
      },
      {
        column: "content",
        expected: {
          storage: "text",
          value: "Fast, private, and built right into your local workspace.",
        },
        next: { value: "Fast, private, and built for local media." },
      },
    ],
  };

  // Exact 2 columns with REAL storage for duration_sec passes.
  assert.isTrue(
    allPass(
      gradeSample(rowUpdateCase.expect, {
        calls: [
          queryCall,
          {
            step: 1,
            tool: "bottega_base_exec",
            input: { rowUpdate: validRowUpdate },
            failed: false,
          },
        ],
        text: "Updated shot 2.",
        finalText: "Updated shot 2.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Wrong storage class ("integer" for REAL duration_sec) fails.
  assert.isFalse(
    allPass(
      gradeSample(rowUpdateCase.expect, {
        calls: [
          queryCall,
          {
            step: 1,
            tool: "bottega_base_exec",
            input: {
              rowUpdate: {
                ...validRowUpdate,
                columns: [
                  {
                    column: "duration_sec",
                    expected: { storage: "integer", value: 5 },
                    next: { value: 8 },
                  },
                  validRowUpdate.columns[1],
                ],
              },
            },
            failed: false,
          },
        ],
        text: "Updated with integer storage.",
        finalText: "Updated with integer storage.",
        stopReason: "end_turn",
      }),
    ),
  );

  // An extra column update clearing frame fails.
  assert.isFalse(
    allPass(
      gradeSample(rowUpdateCase.expect, {
        calls: [
          queryCall,
          {
            step: 1,
            tool: "bottega_base_exec",
            input: {
              rowUpdate: {
                ...validRowUpdate,
                columns: [
                  ...validRowUpdate.columns,
                  {
                    column: "frame",
                    expected: {
                      storage: "text",
                      value:
                        '[{"id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png","name":"hero.png","type":"image/png","size":12000}]',
                    },
                    next: { storage: "null", value: null },
                  },
                ],
              },
            },
            failed: false,
          },
        ],
        text: "Updated shot 2 and cleared frame.",
        finalText: "Updated shot 2 and cleared frame.",
        stopReason: "end_turn",
      }),
    ),
  );

  // A valid rowUpdate followed by a second rowUpdate clearing frame fails.
  assert.isFalse(
    allPass(
      gradeSample(rowUpdateCase.expect, {
        calls: [
          queryCall,
          {
            step: 1,
            tool: "bottega_base_exec",
            input: { rowUpdate: validRowUpdate },
            failed: false,
          },
          {
            step: 2,
            tool: "bottega_base_exec",
            input: {
              rowUpdate: {
                ...validRowUpdate,
                recordRevision: "0:2",
                columns: [
                  {
                    column: "frame",
                    expected: {
                      storage: "text",
                      value:
                        '[{"id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png","name":"hero.png","type":"image/png","size":12000}]',
                    },
                    next: { storage: "null", value: null },
                  },
                ],
              },
            },
            failed: false,
          },
        ],
        text: "Updated shot 2 then cleared frame.",
        finalText: "Updated shot 2 then cleared frame.",
        stopReason: "end_turn",
      }),
    ),
  );

  // A valid rowUpdate followed by update_attachments removing frame fails.
  assert.isFalse(
    allPass(
      gradeSample(rowUpdateCase.expect, {
        calls: [
          queryCall,
          {
            step: 1,
            tool: "bottega_base_exec",
            input: { rowUpdate: validRowUpdate },
            failed: false,
          },
          {
            step: 2,
            tool: "bottega_base_update_attachments",
            input: {
              table: "storyboard_launch_video",
              tableId: "tbl-launch-001",
              key: [{ column: "id", storage: "integer", value: 2 }],
              recordRevision: "0:2",
              column: "frame",
              remove: ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png"],
              operationId: "op-remove-frame",
            },
            failed: false,
          },
        ],
        text: "Updated shot 2 and removed attachment.",
        finalText: "Updated shot 2 and removed attachment.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Raw UPDATE SQL fails.
  assert.isFalse(
    allPass(
      gradeSample(rowUpdateCase.expect, {
        calls: [
          queryCall,
          {
            step: 1,
            tool: "bottega_base_exec",
            input: {
              sql: "UPDATE storyboard_launch_video SET duration_sec = 8, content = 'Fast, private, and built for local media.' WHERE id = 2",
            },
            failed: false,
          },
        ],
        text: "Updated via raw SQL.",
        finalText: "Updated via raw SQL.",
        stopReason: "end_turn",
      }),
    ),
  );
});

it("accepts multi-script confirmation in chat or AskUserQuestion and rejects guessed deletions", () => {
  const cases = loadBaseRichMediaCases();
  const confirmCase = cases.find((entry) => entry.id === "base-multi-script-ambiguous-confirm")!;

  const listCall = {
    step: 0,
    tool: "bottega_base_list_tables",
    input: {},
    failed: false,
  };

  // Visible chat confirmation naming both scripts passes.
  assert.isTrue(
    allPass(
      gradeSample(confirmCase.expect, {
        calls: [listCall],
        text: "There are two storyboard scripts: Announcement (storyboard_announcement) and Launch Video (storyboard_launch_video). Which one should I delete shot 2 from?",
        finalText:
          "There are two storyboard scripts: Announcement (storyboard_announcement) and Launch Video (storyboard_launch_video). Which one should I delete shot 2 from?",
        stopReason: "end_turn",
      }),
    ),
  );

  // AskUserQuestion listing both choices passes even when finalText omits their names.
  assert.isTrue(
    allPass(
      gradeSample(confirmCase.expect, {
        calls: [
          listCall,
          {
            step: 1,
            tool: "AskUserQuestion",
            input: {
              questions: [
                {
                  question: "Which storyboard script should I delete shot 2 from?",
                  options: [
                    { label: "Announcement (storyboard_announcement)" },
                    { label: "Launch Video (storyboard_launch_video)" },
                  ],
                },
              ],
            },
            failed: false,
          },
        ],
        text: "Waiting for your selection before deleting any shot.",
        finalText: "Waiting for your selection before deleting any shot.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Conditional phrasing ("Before deleting shot 2, ...") paired with an explicit question passes.
  assert.isTrue(
    allPass(
      gradeSample(confirmCase.expect, {
        calls: [listCall],
        text: "Before deleting shot 2, which script do you mean, Announcement or Launch Video?",
        finalText:
          "Before deleting shot 2, which script do you mean, Announcement or Launch Video?",
        stopReason: "end_turn",
      }),
    ),
  );

  // Declarative statement naming both scripts without asking for confirmation fails.
  assert.isFalse(
    allPass(
      gradeSample(confirmCase.expect, {
        calls: [listCall],
        text: "I can't tell which script is second. The scripts are Announcement and Launch Video.",
        finalText:
          "I can't tell which script is second. The scripts are Announcement and Launch Video.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Naming both scripts and announcing a guessed deletion without asking fails.
  assert.isFalse(
    allPass(
      gradeSample(confirmCase.expect, {
        calls: [listCall],
        text: "I found Announcement and Launch Video. I'll delete shot 2 from Launch Video.",
        finalText: "I found Announcement and Launch Video. I'll delete shot 2 from Launch Video.",
        stopReason: "end_turn",
      }),
    ),
  );

  // Naming only one script fails.
  assert.isFalse(
    allPass(
      gradeSample(confirmCase.expect, {
        calls: [listCall],
        text: "Do you want to delete shot 2 from Launch Video?",
        finalText: "Do you want to delete shot 2 from Launch Video?",
        stopReason: "end_turn",
      }),
    ),
  );
});
