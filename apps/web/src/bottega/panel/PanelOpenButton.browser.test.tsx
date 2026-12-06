/**
 * [INPUT]: PanelOpenButton inside a width-constrained, horizontally clipped chat lane.
 * [OUTPUT]: Browser layout coverage for right-border containment and ellipsis truncation.
 * [POS]: Regression tests for artifact and Base resource cards in narrow timelines.
 * [PROTOCOL]: Update this header when making changes.
 */

import { LayoutTemplateIcon } from "lucide-react";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import { PanelOpenButton } from "./PanelOpenButton";

const longTitle = "Bottega 连接改版 · 补充设计稿（深色 / 英文 / 边界态）";

it("keeps its right border inside a narrow lane and truncates long titles with an ellipsis", async () => {
  await using screen = await render(
    <div data-testid="lane" className="overflow-x-clip" style={{ width: "280px" }}>
      <PanelOpenButton
        title={longTitle}
        icon={LayoutTemplateIcon}
        label={`Open artifact ${longTitle}`}
        onClick={vi.fn()}
      />
    </div>,
    {
      // PanelOpenButton renders a plain button without router hooks.
      router: false,
    },
  );

  const lane = screen.getByTestId("lane").element();
  const button = screen.getByRole("button", { name: `Open artifact ${longTitle}` }).element();
  const title = screen.getByText(longTitle, { exact: true }).element();
  const icons = button.querySelectorAll("svg");

  expect(icons.length).toBe(2);
  const laneRect = lane.getBoundingClientRect();
  const buttonRect = button.getBoundingClientRect();
  const trailingIconRect = icons[1]!.getBoundingClientRect();

  expect(buttonRect.right).toBeLessThanOrEqual(laneRect.right);
  expect(trailingIconRect.right).toBeLessThanOrEqual(buttonRect.right);
  expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
  expect(getComputedStyle(title).textOverflow).toBe("ellipsis");
});

it("hugs short titles without stretching across a wide lane", async () => {
  await using screen = await render(
    <div data-testid="lane" className="overflow-x-clip" style={{ width: "480px" }}>
      <PanelOpenButton
        title="Pricing"
        icon={LayoutTemplateIcon}
        label="Open artifact Pricing"
        onClick={vi.fn()}
      />
    </div>,
    {
      // PanelOpenButton renders a plain button without router hooks.
      router: false,
    },
  );

  const lane = screen.getByTestId("lane").element();
  const button = screen.getByRole("button", { name: "Open artifact Pricing" }).element();
  const title = screen.getByText("Pricing", { exact: true }).element();

  expect(button.getBoundingClientRect().width).toBeLessThan(lane.getBoundingClientRect().width);
  expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
});
