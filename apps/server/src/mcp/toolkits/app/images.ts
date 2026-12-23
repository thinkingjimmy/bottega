/**
 * [INPUT]: The standard MCP registration and App check results.
 * [OUTPUT]: Image content with the App check findings and screenshot metadata.
 * [POS]: Adapts the App check result for agents that can inspect images.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AppCheckResult, AppCheckShot } from "@t3tools/contracts/bottega";
import * as McpSchema from "effect/ai/McpSchema";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const decodeCheck = Schema.decodeUnknownOption(AppCheckResult);
const isCallToolResult = Schema.is(McpSchema.CallToolResult);

const checkMetadata = Schema.toJsonSchemaDocument(
  Schema.Struct({
    ...AppCheckResult.fields,
    shots: Schema.Array(
      Schema.Struct({
        state: AppCheckShot.fields.state,
        mimeType: AppCheckShot.fields.mimeType,
      }),
    ),
  }),
);

export const appCheckOutputSchema = {
  ...checkMetadata.schema,
  type: "object" as const,
  $defs: checkMetadata.definitions,
};

export function addCheckImages<A extends McpSchema.CallToolResult | McpSchema.InputRequired>(
  result: A,
) {
  if (!isCallToolResult(result) || result.isError) return result;
  const check = Option.getOrUndefined(decodeCheck(result.structuredContent));
  if (!check) return result;
  const metadata = {
    ok: check.ok,
    findings: check.findings,
    shots: check.shots.map(({ state, mimeType }) => ({ state, mimeType })),
  };
  return new McpSchema.CallToolResult({
    structuredContent: metadata,
    content: [
      { type: "text", text: JSON.stringify(metadata) },
      ...check.shots.map(({ data, mimeType }) => ({
        type: "image" as const,
        mimeType,
        data: new Uint8Array(Buffer.from(data, "base64")),
      })),
    ],
  });
}
