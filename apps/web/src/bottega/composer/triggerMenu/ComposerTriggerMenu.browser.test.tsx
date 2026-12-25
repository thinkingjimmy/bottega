/**
 * [INPUT]: ComposerCommandMenu paired with useComposerTriggerMenu over realistic @, /, and $ items.
 * [OUTPUT]: Verifies root recents + categories, in-place drill-down, zero-result fallback, local MRU promotion, silent $ compat, and /btw alias.
 * [POS]: Browser behavior tests for Bottega's unified composer trigger menu.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";

import {
  ComposerCommandMenu,
  type ComposerCommandItem,
} from "~/components/chat/ComposerCommandMenu";
import type { ComposerTrigger } from "~/composer-logic";
import { render } from "../../../../test/render";
import { resetWebComposerTriggerMruForTests } from "./composerTriggerMruStore";
import { useComposerTriggerMenu } from "./useComposerTriggerMenu";

const ENV_ID = EnvironmentId.make("env-1");

const MENTION_ITEMS: ReadonlyArray<ComposerCommandItem> = [
  {
    id: "path:file:src/App.tsx",
    type: "path",
    path: "src/App.tsx",
    pathKind: "file",
    searchTarget: { environmentId: ENV_ID, cwd: "/repo", query: "" },
    label: "App.tsx",
    description: "src",
  },
  {
    id: "path:file:src/main.ts",
    type: "path",
    path: "src/main.ts",
    pathKind: "file",
    searchTarget: { environmentId: ENV_ID, cwd: "/repo", query: "" },
    label: "main.ts",
    description: "src",
  },
  {
    id: "thread:env-1:t-1",
    type: "thread",
    thread: { environmentId: ENV_ID, threadId: ThreadId.make("t-1") },
    label: "Redesign composer triggers",
    description: "2m ago",
  },
  {
    id: "skill:codex:review-diff",
    type: "skill",
    provider: ProviderDriverKind.make("codex"),
    skill: {
      name: "review-diff",
      displayName: "Review diff",
      description: "Review local git changes",
      path: "/skills/review-diff/SKILL.md",
      enabled: true,
    },
    label: "Review diff",
    description: "Review local git changes",
  },
  {
    id: "skill:codex:write-tests",
    type: "skill",
    provider: ProviderDriverKind.make("codex"),
    skill: {
      name: "write-tests",
      displayName: "Write tests",
      description: "Add unit and browser tests",
      path: "/skills/write-tests/SKILL.md",
      enabled: true,
    },
    label: "Write tests",
    description: "Add unit and browser tests",
  },
];

const SLASH_ITEMS: ReadonlyArray<ComposerCommandItem> = [
  {
    id: "slash:side",
    type: "slash-command",
    command: "side",
    label: "/side",
    description: "Ask a side question in a new side chat",
  },
];

function MenuHarness(props: {
  readonly initialTrigger: ComposerTrigger;
  readonly items: ReadonlyArray<ComposerCommandItem>;
  readonly onSelect?: (item: ComposerCommandItem) => void;
}) {
  const [trigger, setTrigger] = useState<ComposerTrigger | null>(props.initialTrigger);
  const triggerMenu = useComposerTriggerMenu({
    trigger,
    items: props.items,
    scopeKey: "project-test",
  });
  const activeEntryId = triggerMenu.entries[0]?.id ?? null;

  return (
    <div className="p-4">
      <button
        type="button"
        onClick={() =>
          setTrigger((current) => (current ? { ...current, query: "review" } : current))
        }
      >
        Filter review
      </button>
      <button
        type="button"
        onClick={() => setTrigger({ kind: "path", query: "", rangeStart: 0, rangeEnd: 1 })}
      >
        Reopen @
      </button>
      <ComposerCommandMenu
        listId="composer-trigger-test"
        composerFormRef={{ current: null }}
        items={triggerMenu.entries.flatMap((entry) => (entry.kind === "item" ? [entry.item] : []))}
        resolvedTheme="light"
        isLoading={false}
        triggerKind={trigger?.kind ?? null}
        triggerQuery={trigger?.query ?? ""}
        triggerMenu={triggerMenu.view}
        onDrillCategory={triggerMenu.drillIn}
        onStepBackCategory={() => {
          triggerMenu.stepBack();
        }}
        triggerSheet={false}
        onCloseTriggerSheet={triggerMenu.closeSheet}
        providerName="Codex"
        activeItemId={activeEntryId}
        onHighlightedItemChange={() => {}}
        onSelect={(item) => {
          triggerMenu.recordSelection(item);
          props.onSelect?.(item);
          setTrigger(null);
        }}
        onDismiss={() => {}}
      />
    </div>
  );
}

function withCleanMru(): Disposable {
  resetWebComposerTriggerMruForTests();
  return {
    [Symbol.dispose]: () => {
      resetWebComposerTriggerMruForTests();
    },
  };
}

describe("ComposerTriggerMenu browser behavior", () => {
  it("shows Recent + category rows on bare @, drills in-place, and promotes selected items via local MRU", async () => {
    using _mru = withCleanMru();
    const onSelect = vi.fn();
    await using screen = await render(
      <MenuHarness
        initialTrigger={{ kind: "path", query: "", rangeStart: 0, rangeEnd: 1 }}
        items={MENTION_ITEMS}
        onSelect={onSelect}
      />,
    );

    await expect.element(screen.getByText("Recent")).toBeVisible();
    await expect.element(screen.getByText("Files and folders")).toBeVisible();
    await expect.element(screen.getByText("Threads")).toBeVisible();
    await expect.element(screen.getByText("Skills")).toBeVisible();

    // Drill into Skills and pick the second skill ("Write tests").
    await userEvent.click(screen.getByText("Skills"));
    await expect.element(screen.getByText("Write tests")).toBeVisible();
    await userEvent.click(screen.getByText("Write tests"));
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "skill:codex:write-tests" }),
    );

    // Reopen bare @: "Write tests" is now promoted into Recent.
    await userEvent.click(screen.getByRole("button", { name: "Reopen @" }));
    await expect.element(screen.getByText("Recent")).toBeVisible();
    await expect.element(screen.getByText("Write tests")).toBeVisible();
  });

  it("offers a cross-category fallback button when filtering inside a drilled category yields zero local hits", async () => {
    using _mru = withCleanMru();
    await using screen = await render(
      <MenuHarness
        initialTrigger={{ kind: "path", query: "", rangeStart: 0, rangeEnd: 1 }}
        items={[MENTION_ITEMS[3]!]}
      />,
    );

    // Also render with a file first, drill into Files, then narrow items to a skill match.
    await screen.unmount();

    function FallbackHarness() {
      const [query, setQuery] = useState("");
      const items = query ? [MENTION_ITEMS[3]!] : MENTION_ITEMS;
      const trigger: ComposerTrigger = {
        kind: "path",
        query,
        rangeStart: 0,
        rangeEnd: 1 + query.length,
      };
      const triggerMenu = useComposerTriggerMenu({ trigger, items, scopeKey: "project-fallback" });
      return (
        <div>
          <button type="button" onClick={() => setQuery("review")}>
            Type review
          </button>
          <ComposerCommandMenu
            listId="composer-fallback-test"
            composerFormRef={{ current: null }}
            items={triggerMenu.entries.flatMap((entry) =>
              entry.kind === "item" ? [entry.item] : [],
            )}
            resolvedTheme="light"
            isLoading={false}
            triggerKind={trigger.kind}
            triggerQuery={trigger.query}
            triggerMenu={triggerMenu.view}
            onDrillCategory={triggerMenu.drillIn}
            onStepBackCategory={() => {
              triggerMenu.stepBack();
            }}
            triggerSheet={false}
            onCloseTriggerSheet={triggerMenu.closeSheet}
            providerName="Codex"
            activeItemId={triggerMenu.entries[0]?.id ?? null}
            onHighlightedItemChange={() => {}}
            onSelect={() => {}}
            onDismiss={() => {}}
          />
        </div>
      );
    }

    await using fallbackScreen = await render(<FallbackHarness />);
    await userEvent.click(fallbackScreen.getByText("Files and folders"));
    await userEvent.click(fallbackScreen.getByRole("button", { name: "Type review" }));

    const fallbackButton = fallbackScreen.getByRole("button", {
      name: "View 1 match across all @",
    });
    await expect.element(fallbackButton).toBeVisible();
    await userEvent.click(fallbackButton);
    await expect.element(fallbackScreen.getByText("Review diff")).toBeVisible();
  });

  it("opens silent $ directly in Skills with a quiet migration note and no back button", async () => {
    using _mru = withCleanMru();
    await using screen = await render(
      <MenuHarness
        initialTrigger={{ kind: "skill", query: "", rangeStart: 0, rangeEnd: 1 }}
        items={[MENTION_ITEMS[3]!, MENTION_ITEMS[4]!]}
      />,
    );

    await expect.element(screen.getByText("Skills moved to @")).toBeVisible();
    await expect.element(screen.getByText("Review diff")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: /Skills/ })).not.toBeInTheDocument();
  });

  it("surfaces quiet alias /btw hint on /side when querying btw", async () => {
    using _mru = withCleanMru();
    await using screen = await render(
      <MenuHarness
        initialTrigger={{ kind: "slash-command", query: "btw", rangeStart: 0, rangeEnd: 4 }}
        items={SLASH_ITEMS}
      />,
    );

    await expect.element(screen.getByText("/side")).toBeVisible();
    await expect.element(screen.getByText("alias /btw")).toBeVisible();
  });
});
