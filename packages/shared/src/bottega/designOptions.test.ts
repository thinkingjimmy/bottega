/**
 * [INPUT]: Design mode/style option values and project ./DESIGN.md availability.
 * [OUTPUT]: Behavioral unit tests for default resolution, explicit None serialization, and option updates.
 * [POS]: Verifies cross-client Bottega Design state transitions shared by Server, Web, Desktop, and Mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { OpenArtifactId } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";
import {
  resolveBottegaDesignOptions,
  serializeBottegaDesignOptions,
  updateBottegaDesignMode,
  updateBottegaDesignStyle,
} from "./designOptions.ts";

describe("designOptions", () => {
  it("resolves defaults from ./DESIGN.md availability and downgrades stale project style", () => {
    expect(resolveBottegaDesignOptions(undefined, false)).toEqual({ mode: "auto", style: "none" });
    expect(resolveBottegaDesignOptions(undefined, true)).toEqual({
      mode: "auto",
      style: "project",
    });
    expect(resolveBottegaDesignOptions({ style: "project" }, false)).toEqual({
      mode: "auto",
      style: "none",
    });
  });

  it("preserves explicit None, artifactId, and designSystemId on the wire independently of probe state", () => {
    const artifactId = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f1");
    const designSystemId = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f2");
    expect(serializeBottegaDesignOptions(undefined)).toBeUndefined();
    expect(serializeBottegaDesignOptions({ mode: "auto" })).toBeUndefined();
    expect(serializeBottegaDesignOptions({ style: "none" })).toEqual({ style: "none" });
    expect(
      serializeBottegaDesignOptions({ mode: "auto", style: "none", artifactId, designSystemId }),
    ).toEqual({
      style: "none",
      artifactId,
      designSystemId,
    });
    expect(serializeBottegaDesignOptions({ designSystemId })).toEqual({ designSystemId });
    expect(serializeBottegaDesignOptions({ mode: "options", style: "apple" })).toEqual({
      mode: "options",
      style: "apple",
    });
  });

  it("updates mode and style while preserving explicit None, target artifactId, and designSystemId", () => {
    const artifactId = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f1");
    const designSystemId = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f2");
    expect(updateBottegaDesignMode(undefined, "ui-journey", false)).toEqual({
      mode: "ui-journey",
    });
    expect(updateBottegaDesignMode({ mode: "ui-journey" }, "auto", false)).toBeUndefined();
    expect(updateBottegaDesignStyle(undefined, "project", false)).toBeUndefined();
    expect(updateBottegaDesignStyle(undefined, "none", false)).toEqual({ style: "none" });
    expect(updateBottegaDesignStyle({ style: "linear" }, "project", true)).toBeUndefined();
    expect(
      updateBottegaDesignMode({ style: "none", artifactId, designSystemId }, "options", false),
    ).toEqual({
      mode: "options",
      style: "none",
      artifactId,
      designSystemId,
    });
    expect(
      updateBottegaDesignStyle({ mode: "ui-journey", artifactId, designSystemId }, "project", true),
    ).toEqual({
      mode: "ui-journey",
      artifactId,
      designSystemId,
    });
    expect(updateBottegaDesignMode({ designSystemId }, "auto", false)).toEqual({
      designSystemId,
    });
  });
});
