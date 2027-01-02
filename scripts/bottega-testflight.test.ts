/**
 * [INPUT]: An in-memory TestFlight app with a signed package and two existing beta groups.
 * [OUTPUT]: Checks the review boundary, automatic notification and safe recovery.
 * [POS]: Exercises the Apple release steps without an account or any network traffic.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Match the file checksum format returned by Apple.
import * as NodeCrypto from "node:crypto";
import { expect, it } from "vite-plus/test";
import { distributeTestFlight } from "./bottega-testflight.ts";

function setup() {
  const pkg = {
    version: "1.2.3",
    number: "19",
    commit: "a".repeat(40),
    easId: "8abc0c72-7088-45ab-b68b-b8686d223c09",
    ipa: "Bottega-1.2.3-19.ipa",
    bytes: Buffer.from("verified"),
    submit: true,
  };
  const id = "79d5714c-59f5-4bca-8c7e-466a3fa9e331";
  const groups = ["Personal Testing", "External Testing"].map((name, index) => ({
    type: "betaGroups",
    id: `1a562551-0105-4e75-9874-a3a9737fd51${index}`,
    attributes: { name, isInternalGroup: index === 0 },
  }));
  const state = {
    uploaded: false,
    processed: false,
    autoNotify: false,
    review: "",
    checksum: NodeCrypto.createHash("md5").update(pkg.bytes).digest("hex"),
    locales: new Set<string>(),
    members: new Set<string>(),
    writes: [] as string[],
  };
  const asc = (...args: string[]) => {
    const value = (flag: string) => args[args.indexOf(flag) + 1]!;
    const action = args
      .slice(
        0,
        args.findIndex((s) => s.startsWith("--")),
      )
      .join(" ");
    switch (action) {
      case "testflight groups list":
        return { data: groups };
      case "builds list": {
        if (value("--version") !== pkg.version || value("--build-number") !== pkg.number)
          throw new Error("Wrong build selector");
        if (!state.processed) return { data: [] };
        const externalBuildState =
          state.review === "APPROVED"
            ? "IN_BETA_TESTING"
            : state.review
              ? "WAITING_FOR_BETA_REVIEW"
              : "READY_FOR_BETA_SUBMISSION";
        return {
          data: [
            {
              id,
              attributes: {
                version: pkg.number,
                expired: false,
                processingState: "VALID",
                buildAudienceType: "APP_STORE_ELIGIBLE",
                usesNonExemptEncryption: false,
              },
            },
          ],
          included: [
            { type: "preReleaseVersions", attributes: { version: pkg.version, platform: "IOS" } },
            { type: "buildUploads", id },
            {
              type: "buildBetaDetails",
              id,
              attributes: { externalBuildState, autoNotifyEnabled: state.autoNotify },
            },
            ...groups.filter((group) => state.members.has(group.id)),
            ...[...state.locales].map((locale) => ({
              type: "betaBuildLocalizations",
              attributes: { locale },
            })),
            ...(state.review
              ? [
                  {
                    type: "betaAppReviewSubmissions",
                    attributes: { betaReviewState: state.review },
                  },
                ]
              : []),
          ],
        };
      }
      case "builds next-build-number":
        return { nextBuildNumber: state.uploaded ? "20" : "19" };
      case "builds uploads list":
        return { data: state.uploaded ? [{ id }] : [] };
      case "builds uploads files list":
        return {
          data: [
            {
              attributes: {
                fileSize: pkg.bytes.length,
                sourceFileChecksums: { file: { algorithm: "MD5", hash: state.checksum } },
              },
            },
          ],
        };
      case "builds upload":
        state.uploaded = true;
        break;
      case "builds wait":
        state.processed = state.uploaded;
        return;
      case "testflight distribution edit":
        state.autoNotify = args.includes("--auto-notify");
        break;
      case "builds test-notes create":
        state.locales.add(value("--locale"));
        break;
      case "builds add-groups":
        state.members.add(value("--group"));
        if (!args.includes("--submit")) break;
        if (value("--group") !== groups[1]?.id) throw new Error("Wrong audience");
      // fall through
      case "testflight review submit":
        if (!state.autoNotify || !args.includes("--confirm") || value("--build-id") !== id)
          throw new Error("Review before setup");
        state.review = "WAITING_FOR_REVIEW";
        break;
      default:
        throw new Error(`Unexpected Apple command: ${action}`);
    }
    state.writes.push(action);
  };
  return { state, groups, run: (submit = true) => distributeTestFlight({ ...pkg, submit }, asc) };
}

it("enables notification before submission and leaves pending or approved reviews alone", () => {
  const { state, run, groups } = setup();
  expect(run(false)).toMatchObject({ status: "preview" });
  expect(state.writes).toHaveLength(0);
  expect(run()).toMatchObject({ review: "WAITING_FOR_REVIEW", autoNotifyEnabled: true });
  expect(state.members).toEqual(new Set(groups.map((group) => group.id)));
  expect(state.locales).toEqual(new Set(["en-US", "zh-Hans"]));
  state.writes.length = 0;
  for (const review of ["WAITING_FOR_REVIEW", "IN_REVIEW", "APPROVED"]) {
    state.review = review;
    expect(run()).toMatchObject({ review });
  }
  state.autoNotify = false;
  expect(() => run()).toThrow("approved");
  state.review = "IN_REVIEW";
  state.members.clear();
  expect(() => run()).toThrow("External Testing");
  expect(state.writes).toHaveLength(0);
});

it("recovers an upload before discovery and a group assignment before review", () => {
  const { state, run, groups } = setup();
  state.uploaded = true;
  state.autoNotify = true;
  state.locales.add("en-US");
  for (const group of groups) state.members.add(group.id);
  expect(run()).toMatchObject({ review: "WAITING_FOR_REVIEW" });
  expect(state.writes).toEqual(["builds test-notes create", "testflight review submit"]);
});

it("refuses a different upload and a rejected build without contacting testers", () => {
  const { state, run } = setup();
  state.uploaded = true;
  state.processed = true;
  state.review = "REJECTED";
  expect(() => run()).toThrow("REJECTED");
  state.review = "";
  state.checksum = "different";
  expect(() => run()).toThrow("does not match");
  expect(state.writes).toHaveLength(0);
});
