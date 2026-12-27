/**
 * [INPUT]: Synthetic `template_install_request` TurnItem records and error values.
 * [OUTPUT]: Unit tests for shared pending, inherited, installed, auto-installed, declined, cancelled, failed display states and answer payloads.
 * [POS]: Unit tests beside `packages/client-runtime/src/template-install-request.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "@effect/vitest";
import { ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactTemplateError } from "@t3tools/contracts/bottega";
import {
  templateInstallRequestAnswerInput,
  templateInstallRequestDisplay,
  templateInstallRequestFailureMessage,
} from "./template-install-request.ts";
import { isTemplateInstallRequestActivityGroup } from "./work-log/threadFeed.ts";

const baseItem = {
  id: TurnItemId.make("turn-item:template-install:1"),
  threadId: ThreadId.make("thread-1"),
  name: "Podcast Digest",
  version: "2.7.0",
  hostLabel: "Mac mini",
  installedVersion: undefined as string | undefined,
  error: undefined as string | undefined,
};

it("maps every installStatus and visibility to the expected display state", () => {
  expect(templateInstallRequestDisplay({ ...baseItem, installStatus: "pending" }, "local")).toEqual(
    { kind: "pending" },
  );

  expect(
    templateInstallRequestDisplay({ ...baseItem, installStatus: "pending" }, "inherited"),
  ).toMatchObject({ kind: "pending-elsewhere" });

  expect(
    templateInstallRequestDisplay(
      { ...baseItem, installStatus: "installed", installedVersion: "2.7.1" },
      "local",
    ),
  ).toMatchObject({
    kind: "answered",
    outcome: "installed",
    label: "Installed v2.7.1 on Mac mini",
  });

  expect(
    templateInstallRequestDisplay({ ...baseItem, installStatus: "auto_installed" }, "local"),
  ).toMatchObject({
    kind: "answered",
    outcome: "auto_installed",
    label: "Auto-installed v2.7.0 on Mac mini",
  });

  expect(
    templateInstallRequestDisplay({ ...baseItem, installStatus: "declined" }, "local"),
  ).toMatchObject({
    kind: "answered",
    outcome: "declined",
    label: "Declined",
  });

  expect(
    templateInstallRequestDisplay({ ...baseItem, installStatus: "cancelled" }, "local"),
  ).toMatchObject({
    kind: "answered",
    outcome: "ended",
    label: "Request ended",
  });

  expect(
    templateInstallRequestDisplay(
      { ...baseItem, installStatus: "failed", error: "Checksum mismatch" },
      "local",
    ),
  ).toMatchObject({
    kind: "answered",
    outcome: "failed",
    label: "Checksum mismatch",
  });
});

it("builds answer input and sanitizes error messages", () => {
  expect(templateInstallRequestAnswerInput(baseItem, "install")).toEqual({
    threadId: baseItem.threadId,
    turnItemId: baseItem.id,
    decision: "install",
  });

  const known = new OpenArtifactTemplateError({
    code: "incompatible",
    message: "Package contains script files.",
  });
  expect(templateInstallRequestFailureMessage(known)).toBe("Package contains script files.");
  expect(templateInstallRequestFailureMessage(new Error("internal stack"))).toBe(
    "Could not answer the template install request. Try again.",
  );
});

it("identifies single-item template_install_request activity groups", () => {
  type GroupArg = Parameters<typeof isTemplateInstallRequestActivityGroup>[0];
  const makeGroup = (types: ReadonlyArray<string>): GroupArg =>
    ({
      type: "activity-group",
      id: "group-1",
      createdAt: "2026-12-26T00:00:00.000Z",
      runId: null,
      activities: types.map((type) => ({
        projectedItem: { item: { type } },
      })),
    }) as unknown as GroupArg;

  expect(isTemplateInstallRequestActivityGroup(makeGroup(["template_install_request"]))).toBe(true);
  expect(isTemplateInstallRequestActivityGroup(makeGroup(["secret_request"]))).toBe(false);
  expect(
    isTemplateInstallRequestActivityGroup(
      makeGroup(["template_install_request", "template_install_request"]),
    ),
  ).toBe(false);
});
