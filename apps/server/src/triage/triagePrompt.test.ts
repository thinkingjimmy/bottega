import { assert, it } from "@effect/vitest";

import { TRIAGE_PLAYBOOK } from "./triagePrompt.ts";

it("routes feedback to the Bottega repository", () => {
  assert.include(TRIAGE_PLAYBOOK, "https://github.com/thinkingjimmy/bottega/issues/new");
  assert.notInclude(TRIAGE_PLAYBOOK, "pingdotgg/t3code");
});
