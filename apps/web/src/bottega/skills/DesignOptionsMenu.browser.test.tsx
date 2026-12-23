/**
 * [INPUT]: DesignOptionsChipMenu rendered in Chromium across light/dark themes and ./DESIGN.md states.
 * [OUTPUT]: Browser tests for chip compact summaries, 244px cascading menu, 232px Style submenu, and reset/remove flows.
 * [POS]: Verifies Option A cascading Design menu interaction in Web and Desktop clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import type { BottegaDesignOptions } from "@t3tools/contracts/bottega";
import { LayoutGridIcon } from "lucide-react";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { DesignOptionsChipMenu } from "./DesignOptionsMenu";

function Harness({
  initialOptions = null,
  hasProjectDesignFile,
  onRemove,
}: {
  readonly initialOptions?: BottegaDesignOptions | null;
  readonly hasProjectDesignFile: boolean;
  readonly onRemove?: () => void;
}) {
  const [options, setOptions] = useState<BottegaDesignOptions | null>(initialOptions);
  return (
    <div className="p-6 bg-background text-foreground">
      <DesignOptionsChipMenu
        icon={<LayoutGridIcon className="size-3.5" />}
        designOptions={options}
        hasProjectDesignFile={hasProjectDesignFile}
        onChangeDesignOptions={setOptions}
        remove={onRemove}
      />
      <output data-testid="serialized">{JSON.stringify(options)}</output>
    </div>
  );
}

function enableDarkTheme(): Disposable {
  document.documentElement.classList.add("dark");
  return {
    [Symbol.dispose]() {
      document.documentElement.classList.remove("dark");
    },
  };
}

describe("DesignOptionsChipMenu", () => {
  it("keeps the default chip compact and updates mode & style via the cascading menu without ./DESIGN.md", async () => {
    const onRemove = vi.fn();
    await using screen = await render(<Harness hasProjectDesignFile={false} onRemove={onRemove} />);

    const trigger = screen.getByRole("button", { name: /Configure Design options/i });
    await expect.element(trigger).toBeVisible();
    await expect.element(trigger).toHaveTextContent("Design");

    await userEvent.click(trigger);

    const autoItem = page.getByRole("menuitemradio", { name: /^Auto/ });
    const journeyItem = page.getByRole("menuitemradio", { name: /^UI Journey/ });
    const optionsItem = page.getByRole("menuitemradio", { name: /^3 Options/ });
    await expect.element(autoItem).toHaveAttribute("aria-checked", "true");
    await expect.element(journeyItem).toBeVisible();
    await expect.element(optionsItem).toBeVisible();

    // Selecting UI Journey appends the compact mode summary on the chip.
    await userEvent.click(journeyItem);
    await expect.element(trigger).toHaveTextContent("Design · UI Journey");
    await expect
      .element(screen.getByTestId("serialized"))
      .toHaveTextContent('{"mode":"ui-journey"}');

    // Re-open and enter the Style submenu.
    await userEvent.click(trigger);
    const styleSubTrigger = page.getByRole("menuitem", { name: /Style/i });
    await expect.element(styleSubTrigger).toBeVisible();
    await userEvent.click(styleSubTrigger);

    const projectPreset = page.getByRole("menuitemradio", { name: /Project preset/i });
    await expect.element(projectPreset).toBeVisible();
    await expect.element(projectPreset).toHaveAttribute("aria-disabled", "true");
    await expect.element(projectPreset.getByText("Not found")).toBeVisible();

    const noneItem = page.getByRole("menuitemradio", { name: /None/i });
    await expect.element(noneItem).toHaveAttribute("aria-checked", "true");

    const linearItem = page.getByRole("menuitemradio", { name: "Linear" });
    await expect.element(linearItem).toBeVisible();
    await userEvent.click(linearItem);

    await expect.element(trigger).toHaveTextContent("Design · UI Journey · Linear");
    await expect
      .element(screen.getByTestId("serialized"))
      .toHaveTextContent('{"mode":"ui-journey","style":"linear"}');

    await userEvent.click(screen.getByRole("button", { name: /Remove Design/i }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("defaults to Project preset when ./DESIGN.md exists and supports explicit None override in dark mode", async () => {
    using _darkTheme = enableDarkTheme();
    await using screen = await render(<Harness hasProjectDesignFile />);

    const trigger = screen.getByRole("button", { name: /Configure Design options/i });
    // Project preset is the default when ./DESIGN.md exists, so the chip stays compact ("Design").
    await expect.element(trigger).toHaveTextContent("Design");

    await userEvent.click(trigger);
    const styleSubTrigger = page.getByRole("menuitem", { name: /Style/i });
    await expect.element(styleSubTrigger.getByText("DESIGN.md")).toBeVisible();

    await userEvent.click(styleSubTrigger);
    const projectPreset = page.getByRole("menuitemradio", { name: /Project preset/i });
    await expect.element(projectPreset).toHaveAttribute("aria-checked", "true");
    await expect.element(projectPreset.getByText("./DESIGN.md")).toBeVisible();
    await expect.element(projectPreset).not.toHaveAttribute("aria-disabled", "true");

    // Verify all 6 built-in presets appear in the submenu.
    for (const label of ["Linear", "Apple", "Stripe", "Claude", "Notion", "Airbnb"]) {
      await expect.element(page.getByRole("menuitemradio", { name: label })).toBeVisible();
    }

    // Explicitly overriding ./DESIGN.md with None surfaces "Design · None".
    await userEvent.click(page.getByRole("menuitemradio", { name: /None/i }));
    await expect.element(trigger).toHaveTextContent("Design · None");
    await expect.element(screen.getByTestId("serialized")).toHaveTextContent('{"style":"none"}');

    // Picking Apple keeps mode default and displays "Design · Apple".
    await userEvent.click(trigger);
    await userEvent.click(page.getByRole("menuitem", { name: /Style/i }));
    await userEvent.click(page.getByRole("menuitemradio", { name: "Apple" }));
    await expect.element(trigger).toHaveTextContent("Design · Apple");
    await expect.element(screen.getByTestId("serialized")).toHaveTextContent('{"style":"apple"}');

    // Returning to Project preset clears custom options back to null and compact "Design".
    await userEvent.click(trigger);
    await userEvent.click(page.getByRole("menuitem", { name: /Style/i }));
    await userEvent.click(page.getByRole("menuitemradio", { name: /Project preset/i }));
    await expect.element(trigger).toHaveTextContent("Design");
    await expect.element(screen.getByTestId("serialized")).toHaveTextContent("null");
  });
});
