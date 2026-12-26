/**
 * [INPUT]: Device sidebar settings and the shared row and server layout primitives.
 * [OUTPUT]: Native defaults, profile isolation, empty rows and local edit precedence tests.
 * [POS]: Mobile Appearance sidebar regression coverage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";
import {
  applySidebarRowPreset,
  resolveTemplateLines,
  readSidebarRows,
  setUniformCardHeight,
} from "@t3tools/client-runtime/bottega/sidebar-templates";
import {
  moveSidebarRowToken,
  newestAgentSidebarRowLayout,
} from "@t3tools/client-runtime/thread-row-layout";
import {
  hasMobileSidebarTemplate,
  mobileSidebarPatch,
  mobileSidebarSelection,
} from "./sidebarPreferences";
import {
  mobileProjectGroupingModePatch,
  resolveMobileProjectGroupingSettings,
} from "../../../state/project-grouping.logic";

describe("Mobile sidebar preferences", () => {
  it("keeps automatic computer labels when only empty rows change", () => {
    const { layout } = mobileSidebarSelection({});
    const saved = mobileSidebarPatch({}, setUniformCardHeight(layout, false), "emptyRows");
    expect(hasMobileSidebarTemplate(saved)).toBe(false);
    expect(hasMobileSidebarTemplate({ ...saved, boringSidebarEnabled: true })).toBe(false);
    const selected = mobileSidebarPatch({}, layout);
    expect(hasMobileSidebarTemplate(selected)).toBe(true);
    const changed = mobileSidebarPatch(selected, setUniformCardHeight(layout, false), "emptyRows");
    expect(hasMobileSidebarTemplate(changed)).toBe(true);
  });

  it("keeps template intent separate when the other organization is saved or reset", () => {
    const { input, layout } = mobileSidebarSelection({});
    const inbox = mobileSidebarPatch({}, applySidebarRowPreset(layout, "minimal", input));
    const folders = { ...inbox, boringSidebarEnabled: true };
    expect(hasMobileSidebarTemplate(folders)).toBe(false);
    const compact = mobileSidebarSelection(folders).layout;
    const selected = { ...folders, ...mobileSidebarPatch(folders, compact) };
    expect(hasMobileSidebarTemplate(selected)).toBe(true);
    const reset = { ...selected, ...mobileSidebarPatch(selected, compact, "reset") };
    expect(hasMobileSidebarTemplate(reset)).toBe(false);
    expect(hasMobileSidebarTemplate({ ...reset, boringSidebarEnabled: false })).toBe(true);
  });

  it("starts compact and remembers a custom folder layout independently of either inbox", () => {
    const { input, layout, preset } = mobileSidebarSelection({ boringSidebarEnabled: true });
    expect(preset).toBe("compact");
    expect(layout.top.find((t) => t.id === "title")?.form).toBe("wrap");
    const initial = {
      boringSidebarEnabled: true,
      threadRowLayoutSetAt: "2099-01-01T00:00:00.000Z",
    };
    const minimal = applySidebarRowPreset(layout, "minimal", input);
    const custom = moveSidebarRowToken(minimal, "environment", "bottom", 0);
    const p = { ...initial, ...mobileSidebarPatch(initial, custom) };
    // The device clock can lag the server. Equal timestamps must also block replay.
    expect(p.threadRowLayoutSetAt).toBe(initial.threadRowLayoutSetAt);
    expect(mobileSidebarSelection(p).preset).toBe("custom");
    expect(mobileSidebarSelection({ ...p, boringSidebarEnabled: false }).preset).toBe("compact");
    expect(
      mobileSidebarSelection({ ...p, boringSidebarEnabled: false, workingShelfEnabled: false })
        .preset,
    ).toBe("compact");
    const changed = mobileSidebarPatch(p, minimal);
    const state = mobileSidebarSelection({ ...p, ...changed });
    expect(state.layout.bottom).toHaveLength(0);
    expect(readSidebarRows(state.input, true).bottom.map((t) => t.id)).toEqual(["environment"]);
    expect(
      newestAgentSidebarRowLayout(
        [
          {
            settings: {
              defaultSidebarRowLayoutSetAt: initial.threadRowLayoutSetAt,
              defaultSidebarRowLayout: {},
            },
          },
        ],
        changed.threadRowLayoutSetAt!,
      ),
    ).toBeNull();
  });

  it("does not reserve missing rows until the template has a detail field", () => {
    const { layout, input } = mobileSidebarSelection({ boringSidebarEnabled: true });
    const minimal = applySidebarRowPreset(layout, "minimal", input);
    const withPr = moveSidebarRowToken(minimal, "pullRequest", "bottom", 0);
    const resolve = (rows: typeof layout, pr = false) =>
      resolveTemplateLines({
        lines: rows,
        keepLines: rows.keepLines,
        titleLine: "top",
        hasContent: (t) => t.id === "pullRequest" && pr,
      });
    expect(resolve(minimal).bottom).toBeNull();
    expect(resolve(withPr).bottom).not.toBeNull();
    expect(resolve(setUniformCardHeight(withPr, false)).bottom).toBeNull();
    expect(resolve(setUniformCardHeight(withPr, false), true).bottom).not.toBeNull();
  });

  it("uses the saved repository grouping and omits unsupported terminal badges", () => {
    expect(
      resolveMobileProjectGroupingSettings(mobileProjectGroupingModePatch("separate"))
        .sidebarProjectGroupingMode,
    ).toBe("separate");
    const { layout } = mobileSidebarSelection({
      threadRowLayout: { top: ["title", "terminals"], bottom: ["branch"] },
    });
    expect(layout.top.map((t) => t.id)).not.toContain("terminals");
    expect(layout.bottom.map((t) => t.id)).toContain("branch");
  });
});
