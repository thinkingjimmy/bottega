/**
 * [INPUT]: Workspace and AppBar iOS native search dismissal states.
 * [OUTPUT]: Unit tests for iOS 27 integrated search close-button state sync.
 * [POS]: Verifies search exits cleanly on visible dismissal while preserving hidden-tab and already-cancelled states.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import {
  resolveAppBarSearchDismissAction,
  resolveWorkspaceSearchDismissAction,
} from "./iosSearchDismiss.logic";

describe("resolveWorkspaceSearchDismissAction", () => {
  it("cancels an active or expanded search when iOS dismisses it on the visible screen", () => {
    expect(
      resolveWorkspaceSearchDismissAction({
        hostVisible: true,
        searchMode: "active",
        query: "ledger",
        dismissedText: "",
      }),
    ).toBe("cancel");
    expect(
      resolveWorkspaceSearchDismissAction({
        hostVisible: true,
        searchMode: "expanded",
        query: "ledger",
        dismissedText: "",
      }),
    ).toBe("cancel");
    expect(
      resolveWorkspaceSearchDismissAction({
        hostVisible: true,
        searchMode: "expanded",
        query: "",
        dismissedText: "",
      }),
    ).toBe("cancel");
  });

  it("clears native text before cancelling when dismissal leaves stale text in the field", () => {
    expect(
      resolveWorkspaceSearchDismissAction({
        hostVisible: true,
        searchMode: "expanded",
        query: "ledger",
        dismissedText: "ledger",
      }),
    ).toBe("clear-and-cancel");
  });

  it("ignores dismissals from hidden tabs, covered screens, or searches already at rest", () => {
    expect(
      resolveWorkspaceSearchDismissAction({
        hostVisible: false,
        searchMode: "expanded",
        query: "ledger",
        dismissedText: "",
      }),
    ).toBe("ignore");
    expect(
      resolveWorkspaceSearchDismissAction({
        hostVisible: true,
        searchMode: "resting",
        query: "",
        dismissedText: "",
      }),
    ).toBe("ignore");
  });
});

describe("resolveAppBarSearchDismissAction", () => {
  it("clears the controlled query when iOS already emptied the native field on close", () => {
    expect(
      resolveAppBarSearchDismissAction({
        currentText: "ledger",
        dismissedText: "",
      }),
    ).toBe("clear-query");
  });

  it("clears both the native field and controlled query when UIKit dismisses with retained text", () => {
    expect(
      resolveAppBarSearchDismissAction({
        currentText: "ledger",
        dismissedText: "ledger",
      }),
    ).toBe("clear-native-and-query");
    expect(
      resolveAppBarSearchDismissAction({
        currentText: "",
        dismissedText: "ledger",
      }),
    ).toBe("clear-native-and-query");
  });

  it("ignores dismissals when both controlled and native search text are already empty", () => {
    expect(
      resolveAppBarSearchDismissAction({
        currentText: "",
        dismissedText: "",
      }),
    ).toBe("ignore");
  });
});
