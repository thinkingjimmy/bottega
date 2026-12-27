/**
 * [INPUT]: BottegaThreadGroupEditor mounted inside a real browser viewport with pointer and keyboard input.
 * [OUTPUT]: Browser tests covering popover open/close, accessible tablist keyboard navigation, color drawer, custom emoji paste, and monogram form safety.
 * [POS]: Browser coverage for Bottega's Edit group editor in apps/web/src/bottega/panel.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";

import type { ProjectIconOverride } from "@t3tools/contracts/project";
import { useState } from "react";
import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import BottegaThreadGroupEditor from "./BottegaThreadGroupEditor";

function Harness(props: {
  readonly initialName: string;
  readonly initialIcon: ProjectIconOverride | undefined;
}) {
  const [name, setName] = useState(props.initialName);
  const [icon, setIcon] = useState<ProjectIconOverride | null | undefined>(props.initialIcon);
  const [submitted, setSubmitted] = useState(false);
  return (
    <form
      className="mx-auto mt-10 w-96 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
      }}
    >
      <BottegaThreadGroupEditor
        name={name}
        onNameChange={setName}
        fallbackName={props.initialName}
        icon={icon}
        onIconChange={setIcon}
      />
      <output aria-label="Submitted">{submitted ? "yes" : "no"}</output>
    </form>
  );
}

describe("BottegaThreadGroupEditor", () => {
  it("opens the popover, navigates tabs with arrow keys, removes icons cleanly, and closes on Escape", async () => {
    await using screen = await render(
      <Harness initialName="Multi Column Polish" initialIcon={{ kind: "emoji", emoji: "🧠" }} />,
      // Component renders standalone outside router context.
      { router: false },
    );

    const trigger = screen.getByRole("button", { name: "Choose group icon" });
    await expect
      .element(screen.getByRole("textbox", { name: "Group name" }))
      .toHaveValue("Multi Column Polish");
    await expect.element(trigger).toHaveTextContent("🧠");
    await expect.element(page.getByRole("tablist", { name: "Icon type" })).not.toBeInTheDocument();

    // Open popover and verify Emoji tab is selected with roving tabindex and Remove enabled.
    await userEvent.click(trigger);
    const iconsTab = page.getByRole("tab", { name: "Icons" });
    const emojiTab = page.getByRole("tab", { name: "Emoji" });
    const monogramTab = page.getByRole("tab", { name: "Monogram" });
    const removeButton = page.getByRole("button", { name: "Remove icon" });

    await expect.element(emojiTab).toHaveAttribute("aria-selected", "true");
    await expect.element(emojiTab).toHaveAttribute("tabindex", "0");
    await expect.element(iconsTab).toHaveAttribute("tabindex", "-1");
    await expect.element(removeButton).not.toBeDisabled();

    // Keyboard arrow navigation activates adjacent tabs while keeping the existing emoji visible.
    await userEvent.click(emojiTab);
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(monogramTab).toHaveFocus();
    await expect.element(monogramTab).toHaveAttribute("aria-selected", "true");
    await expect.element(trigger).toHaveTextContent("🧠");

    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    await expect.element(iconsTab).toHaveFocus();
    await expect.element(iconsTab).toHaveAttribute("aria-selected", "true");
    await expect.element(trigger).toHaveTextContent("🧠");

    // Removing the icon clears the trigger, disables Remove, and leaves icon tiles unpressed.
    await userEvent.click(removeButton);
    await expect.element(removeButton).toBeDisabled();
    await expect.element(trigger).not.toHaveTextContent("🧠");
    await expect
      .element(page.getByRole("button", { name: "Folder Code" }))
      .toHaveAttribute("aria-pressed", "false");

    // Escape closes the popover cleanly.
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("tablist", { name: "Icon type" })).not.toBeInTheDocument();
  });

  it("toggles the icon color drawer, applies pasted emojis, and keeps Enter in monogram inside the popover", async () => {
    await using screen = await render(
      <Harness initialName="Release Prep" initialIcon={undefined} />,
      // Component renders standalone outside router context.
      { router: false },
    );

    const trigger = screen.getByRole("button", { name: "Choose group icon" });
    await userEvent.click(trigger);

    // Color drawer toggles open, closes after picking a color, and enables Remove once an icon is picked.
    const colorToggle = page.getByRole("button", { name: "Icon color" });
    await expect.element(colorToggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(colorToggle);
    await expect.element(colorToggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(page.getByRole("button", { name: "Rose" }));
    await expect.element(colorToggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(page.getByRole("button", { name: "Remove icon" })).toBeDisabled();

    const rocketButton = page.getByRole("button", { name: "Rocket" });
    await userEvent.click(rocketButton);
    await expect.element(rocketButton).toHaveAttribute("aria-pressed", "true");
    await expect.element(page.getByRole("button", { name: "Remove icon" })).not.toBeDisabled();

    // Emoji search empty state + custom pasted emoji banner update the trigger cleanly.
    await userEvent.click(page.getByRole("tab", { name: "Emoji" }));
    const emojiSearch = page.getByRole("searchbox", { name: "Search or paste an emoji" });
    await userEvent.fill(emojiSearch, "zzzz-no-match");
    await expect.element(page.getByText("No matching emojis.")).toBeVisible();

    await userEvent.fill(emojiSearch, "🦊");
    await userEvent.click(page.getByRole("button", { name: /Use pasted emoji/ }));
    await expect.element(trigger).toHaveTextContent("🦊");

    // Monogram invalid text marks input invalid, disables apply badge, and Enter neither submits nor overwrites the emoji.
    await userEvent.click(page.getByRole("tab", { name: "Monogram" }));
    const lettersInput = page.getByRole("textbox", { name: "Letters" });
    const applyBadge = page.getByRole("button", { name: "Use monogram icon" });
    await userEvent.fill(lettersInput, "XYZ");
    await expect.element(lettersInput).toHaveAttribute("aria-invalid", "true");
    await expect.element(applyBadge).toBeDisabled();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("status", { name: "Submitted" })).toHaveTextContent("no");
    await expect.element(trigger).toHaveTextContent("🦊");

    // Valid monogram input re-enables badge and updates the visible trigger.
    await userEvent.fill(lettersInput, "q4");
    await expect.element(lettersInput).toHaveAttribute("aria-invalid", "false");
    await expect.element(applyBadge).not.toBeDisabled();
    await expect.element(trigger).toHaveTextContent("Q4");
  });
});
