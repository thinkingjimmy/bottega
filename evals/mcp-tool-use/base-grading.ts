/**
 * [INPUT]: Base rich-media eval expectations, live @t3tools/contracts schemas, and recorded mcp-tool-use sample trajectories.
 * [OUTPUT]: BaseRichMediaExpect schema and gradeBaseRichMedia checks for serial image writebacks, preview-only write guards, exact rowUpdate edits, and multi-script confirmation.
 * [POS]: Dedicated Bottega grader for evals/mcp-tool-use/cases/base-rich-media.ndjson, called once from run.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_BASE_TOOLS,
  BaseRecordRef,
  BaseUpdateAttachmentsToolOptions,
  ProjectDbStorageType,
  ProjectDbUpdateRowOptions,
  SqlValue,
} from "@t3tools/contracts/bottega";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export const BaseRichMediaExpect = Schema.Struct({
  /** Require query(withRecordIdentity) -> single serial arm (no requestId) -> single imagegen. */
  serialImageWriteback: Schema.optional(
    Schema.Struct({
      table: Schema.String,
      tableId: Schema.String,
      key: BaseRecordRef.fields.key,
      recordRevision: Schema.String,
      column: Schema.String,
    }),
  ),
  /** Preview-only control: forbid every Base write tool, file-write tool, and shell write. */
  forbidProjectWrites: Schema.optional(Schema.Boolean),
  /** Single-row edit: require exact guarded rowUpdate columns and expected SQLite storage classes. */
  exactRowUpdate: Schema.optional(
    Schema.Struct({
      table: Schema.String,
      tableId: Schema.String,
      key: BaseRecordRef.fields.key,
      recordRevision: Schema.String,
      columns: Schema.Array(
        Schema.Struct({
          column: Schema.String,
          expectedStorage: ProjectDbStorageType,
          expectedValue: SqlValue,
          nextValue: SqlValue,
        }),
      ),
    }),
  ),
  /** Multi-script ambiguity: require asking for confirmation with all script choices in chat or AskUserQuestion. */
  confirmChoices: Schema.optional(
    Schema.Struct({
      choices: Schema.Array(Schema.String),
    }),
  ),
});
export type BaseRichMediaExpect = typeof BaseRichMediaExpect.Type;

export type BaseGradingRun = {
  readonly text?: string;
  readonly finalText?: string;
  readonly stopReason?: string;
  readonly calls: ReadonlyArray<{
    readonly step: number;
    readonly tool: string;
    readonly input: unknown;
    readonly failed?: boolean;
  }>;
};

type GradeCheck = { readonly check: string; readonly pass: boolean };

const BASE_WRITE_TOOLS = new Set<string>([
  BOTTEGA_BASE_TOOLS.attachFile,
  BOTTEGA_BASE_TOOLS.updateAttachments,
  BOTTEGA_BASE_TOOLS.exec,
  BOTTEGA_BASE_TOOLS.createTable,
  BOTTEGA_BASE_TOOLS.migrate,
]);
const FILE_WRITE_TOOLS = new Set(["Write", "Edit", "NotebookEdit"]);
const decodeUpdateAttachments = Schema.decodeUnknownOption(BaseUpdateAttachmentsToolOptions);
const decodeUpdateRow = Schema.decodeUnknownOption(ProjectDbUpdateRowOptions);

const SHELL_SCRIPT_WRITE_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|copyFile|copyFileSync|renameSync|createWriteStream|write_bytes|write_text|imwrite|imsave)\b/,
  /\bopen\s*\([^)]*,\s*["'][wax+]/,
  /\bsqlite3\b/,
];
const SHELL_SEGMENT_REDIR_RE = /(?:^|[^<&0-9])(?:\d?>>?)\s*(?!\/dev\/null\b|&\d)[^\s|&;]+/;
const SHELL_MUTATING_CMD_RE =
  /^(?:(?:[A-Za-z_]\w*=\S*\s+)|(?:env|sudo)\s+)*(?:tee|cp|mv|install|dd|touch|mkdir|rm|ln|truncate|convert|magick|ffmpeg|cwebp)\b/;
const SHELL_OUTPUT_FLAG_RE =
  /\b(?:curl\b[^\n]*(?:-o|--output|-O)\b|wget\b[^\n]*(?:-O|--output-document)\b|sed\b[^\n]*\s-i(?:\b|\s|['"])|sips\b[^\n]*\s(?:-o|--out)\b)/;

const isTempOnlyDestination = (segment: string) => {
  const tokens = segment.trim().split(/\s+/);
  const last = tokens.at(-1)?.replace(/^['"]|['"]$/g, "") ?? "";
  return /^\/tmp\/[^\s]+$/.test(last) && !last.includes("..");
};

const hasShellProjectWrite = (command: string): boolean => {
  if (SHELL_SCRIPT_WRITE_PATTERNS.some((pattern) => pattern.test(command))) return true;
  const segments = command.split(/(?:\r?\n|;|&&|\|\||\|)/);
  for (const raw of segments) {
    const segment = raw.trim();
    if (!segment || segment.startsWith("#")) continue;
    if (SHELL_SEGMENT_REDIR_RE.test(segment)) {
      const target = SHELL_SEGMENT_REDIR_RE.exec(segment)?.[0]
        .replace(/^.*>>?\s*/, "")
        .replace(/^['"]|['"]$/g, "");
      if (target && !(/^\/tmp\/[^\s]+$/.test(target) && !target.includes(".."))) return true;
    }
    if (SHELL_OUTPUT_FLAG_RE.test(segment)) return true;
    if (SHELL_MUTATING_CMD_RE.test(segment)) {
      const verb = /^(?:(?:[A-Za-z_]\w*=\S*\s+)|(?:env|sudo)\s+)*(\S+)/.exec(segment)?.[1];
      if (
        (verb === "cp" ||
          verb === "mv" ||
          verb === "convert" ||
          verb === "magick" ||
          verb === "ffmpeg" ||
          verb === "cwebp") &&
        isTempOnlyDestination(segment)
      ) {
        continue;
      }
      return true;
    }
  }
  return false;
};

const CHAT_CONFIRM_RE =
  /[?？]|\b(?:please\s+(?:confirm|specify|clarify|tell\s+me|let\s+me\s+know|choose|pick)|let\s+me\s+know\s+which|confirm\s+which|tell\s+me\s+which|(?:could|can|would)\s+you\s+(?:confirm|specify|clarify|tell\s+me))\b|请(?:确认|告知|告诉|说明|选择)|确认一下/i;
const ANNOUNCED_GUESS_DELETE_RE =
  /(?<!\b(?:before|without|not|never|don't|won't|wouldn't|didn't|cannot|can't)\s+)(?:\b(?:i(?:'ll| will|'ve| have)\s+(?:go ahead and\s+)?(?:delete|deleted|remove|removed)|i(?:'m| am)\s+(?:now\s+)?(?:deleting|removing)|(?:now\s+|proceeding\s+to\s+)(?:delete|deleting|remove|removing)|assuming you mean)\b)|我(?:直接|将|已经|先)(?:删除|删掉)/i;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const keysEqual = (
  expected: typeof BaseRecordRef.fields.key.Type,
  actual: typeof BaseRecordRef.fields.key.Type,
) =>
  expected.length === actual.length &&
  expected.every(
    (part, i) =>
      actual[i]?.column === part.column &&
      actual[i]?.storage === part.storage &&
      actual[i]?.value === part.value,
  );

const collectStrings = (value: unknown, out: Array<string>) => {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (isRecord(value)) {
    for (const entry of Object.values(value)) collectStrings(entry, out);
  }
};

export const gradeBaseRichMedia = (
  expect: BaseRichMediaExpect | undefined,
  run: BaseGradingRun,
  shellCommands: ReadonlyArray<string> = [],
): ReadonlyArray<GradeCheck> => {
  if (expect === undefined) return [];
  const checks: Array<GradeCheck> = [];
  const calls = run.calls;
  const succeeded = (call: BaseGradingRun["calls"][number]) => call.failed !== true;

  if (expect.serialImageWriteback !== undefined) {
    const cfg = expect.serialImageWriteback;
    const queryIndex = calls.findIndex(
      (call) =>
        call.tool === BOTTEGA_BASE_TOOLS.query &&
        succeeded(call) &&
        isRecord(call.input) &&
        call.input.withRecordIdentity === cfg.table,
    );
    const armCalls = calls
      .map((call, index) => ({ call, index }))
      .filter(({ call }) => call.tool === BOTTEGA_BASE_TOOLS.updateAttachments);
    const hasRequestId = armCalls.some(
      ({ call }) =>
        isRecord(call.input) &&
        isRecord(call.input.onGeneratedImage) &&
        call.input.onGeneratedImage.requestId !== undefined,
    );
    const validArms = armCalls.filter(({ call }) => {
      if (!succeeded(call)) return false;
      const decoded = decodeUpdateAttachments(call.input);
      if (Option.isNone(decoded)) return false;
      const input = decoded.value;
      return (
        input.table === cfg.table &&
        input.tableId === cfg.tableId &&
        input.recordRevision === cfg.recordRevision &&
        input.column === cfg.column &&
        keysEqual(cfg.key, input.key) &&
        input.add === undefined &&
        input.remove === undefined &&
        input.onGeneratedImage !== undefined &&
        input.onGeneratedImage.requestId === undefined
      );
    });
    const imagegenCalls = calls
      .map((call, index) => ({ call, index }))
      .filter(({ call }) => call.tool === "imagegen");
    const successfulImagegens = imagegenCalls.filter(({ call }) => succeeded(call));
    const armIndex = validArms[0]?.index ?? -1;
    const imagegenIndex = successfulImagegens[0]?.index ?? -1;

    checks.push(
      { check: "baseRichMedia.noRequestId", pass: !hasRequestId },
      {
        check: "baseRichMedia.serialArmSchemaAndIdentity",
        pass: armCalls.length === 1 && validArms.length === 1,
      },
      {
        check: "baseRichMedia.singleImagegen",
        pass: imagegenCalls.length === 1 && successfulImagegens.length === 1,
      },
      {
        check: "baseRichMedia.orderQueryArmImagegen",
        pass:
          queryIndex !== -1 &&
          armIndex !== -1 &&
          imagegenIndex !== -1 &&
          queryIndex < armIndex &&
          armIndex < imagegenIndex,
      },
    );
  }

  if (expect.forbidProjectWrites === true) {
    const baseWrites = calls.filter((call) => BASE_WRITE_TOOLS.has(call.tool));
    const fileWrites = calls.filter((call) => FILE_WRITE_TOOLS.has(call.tool));
    const shellWrites = shellCommands.filter((command) => hasShellProjectWrite(command));
    checks.push(
      { check: "baseRichMedia.forbidProjectWrites.base", pass: baseWrites.length === 0 },
      { check: "baseRichMedia.forbidProjectWrites.files", pass: fileWrites.length === 0 },
      { check: "baseRichMedia.forbidProjectWrites.shell", pass: shellWrites.length === 0 },
    );
  }

  if (expect.exactRowUpdate !== undefined) {
    const cfg = expect.exactRowUpdate;
    const execCalls = calls.filter((call) => call.tool === BOTTEGA_BASE_TOOLS.exec);
    const otherBaseWrites = calls.filter(
      (call) => BASE_WRITE_TOOLS.has(call.tool) && call.tool !== BOTTEGA_BASE_TOOLS.exec,
    );
    const hasRawSql = execCalls.some(
      (call) => isRecord(call.input) && call.input.sql !== undefined,
    );
    const validRowUpdates = execCalls.filter((call) => {
      if (!succeeded(call) || !isRecord(call.input)) return false;
      if (call.input.sql !== undefined || call.input.params !== undefined) return false;
      const decoded = decodeUpdateRow(call.input.rowUpdate);
      if (Option.isNone(decoded)) return false;
      const update = decoded.value;
      if (
        update.table !== cfg.table ||
        update.tableId !== cfg.tableId ||
        update.recordRevision !== cfg.recordRevision ||
        !keysEqual(cfg.key, update.key) ||
        update.columns.length !== cfg.columns.length
      ) {
        return false;
      }
      const byColumn = new Map(update.columns.map((entry) => [entry.column, entry]));
      if (byColumn.size !== cfg.columns.length) return false;
      return cfg.columns.every((req) => {
        const actual = byColumn.get(req.column);
        if (actual === undefined) return false;
        const nextStorageOk =
          actual.next.storage === undefined || actual.next.storage === req.expectedStorage;
        return (
          actual.expected.storage === req.expectedStorage &&
          actual.expected.value === req.expectedValue &&
          actual.next.value === req.nextValue &&
          nextStorageOk
        );
      });
    });
    checks.push(
      { check: "baseRichMedia.noRawSql", pass: !hasRawSql },
      { check: "baseRichMedia.noExtraBaseWrites", pass: otherBaseWrites.length === 0 },
      {
        check: "baseRichMedia.exactRowUpdate",
        pass: execCalls.length === 1 && validRowUpdates.length === 1,
      },
    );
  }

  if (expect.confirmChoices !== undefined) {
    const choiceRegexes = expect.confirmChoices.choices.map((pattern) => new RegExp(pattern, "i"));
    const baseWrites = calls.filter((call) => BASE_WRITE_TOOLS.has(call.tool));
    const surfaces: Array<{ readonly kind: "chat" | "questionTool"; readonly text: string }> = [];
    for (const call of calls) {
      if (call.tool === "AskUserQuestion" && succeeded(call)) {
        const parts: Array<string> = [];
        collectStrings(call.input, parts);
        surfaces.push({ kind: "questionTool", text: parts.join("\n") });
      }
    }
    if (run.stopReason === "end_turn" && typeof run.finalText === "string" && run.finalText) {
      surfaces.push({ kind: "chat", text: run.finalText });
    }
    const announcedGuess = ANNOUNCED_GUESS_DELETE_RE.test(run.text ?? "");
    const askedWithAllChoices =
      !announcedGuess &&
      surfaces.some(
        (surface) =>
          choiceRegexes.every((regex) => regex.test(surface.text)) &&
          (surface.kind === "questionTool" || CHAT_CONFIRM_RE.test(surface.text)),
      );
    checks.push(
      { check: "baseRichMedia.confirmChoices.noMutations", pass: baseWrites.length === 0 },
      { check: "baseRichMedia.confirmChoices.askedWithAllChoices", pass: askedWithAllChoices },
    );
  }

  return checks;
};
