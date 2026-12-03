/**
 * [INPUT]: The mounted Sketch canvas, pointer capture, and the actual eraser worker.
 * [OUTPUT]: Checks painted ink after drawing, an asynchronous erase, and undo.
 * [POS]: Browser coverage for canvas gestures and worker responses.
 * [PROTOCOL]: Update this header when making changes.
 */

import { sketchLabels } from "@t3tools/shared/bottega/sketch-labels";
import { expect, it, vi } from "vite-plus/test";
import { commands, userEvent, type Locator } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../../test/render";
import SketchWorkspace from "./SketchWorkspace";

async function drag(board: Locator, from: { x: number; y: number }, to: { x: number; y: number }) {
  const { width, height } = board.element().getBoundingClientRect();
  const position = ({ x, y }: { x: number; y: number }) => ({
    x: Math.round(x * width),
    y: Math.round(y * height),
  });
  await userEvent.hover(board, { position: position(from) });
  await commands.pointerDown();
  try {
    await userEvent.hover(board, { position: position(to), force: true });
  } finally {
    await commands.pointerUp();
  }
}

it("paints a stroke, erases across it through the worker, and restores the erased pixels on Undo", async () => {
  const labels = sketchLabels((message) => message);
  await using screen = await render(
    <SketchWorkspace labels={labels} read={null} save={async () => {}} close={() => {}} />,
  );
  const board = screen.getByLabelText(labels["sketch.canvas"]);
  await expect.element(board).toBeVisible();
  const canvas = board.element().querySelector("canvas")!;
  const ink = (x: number, y: number) => {
    const context = canvas.getContext("2d")!;
    const [red, , , alpha] = context.getImageData(
      Math.round(canvas.width * x),
      Math.round(canvas.height * y),
      1,
      1,
    ).data;
    return alpha! > 20 && red! < 200;
  };

  await userEvent.click(screen.getByRole("button", { name: labels["sketch.pen"], exact: true }));
  await drag(board, { x: 0.2, y: 0.35 }, { x: 0.8, y: 0.35 });
  await expect.element(board).toHaveAttribute("data-sketch-elements", "1");
  await vi.waitFor(() => expect(ink(0.5, 0.35)).toBe(true));

  await userEvent.click(screen.getByRole("button", { name: labels["sketch.eraser"], exact: true }));
  await drag(board, { x: 0.5, y: 0.29 }, { x: 0.5, y: 0.41 });
  await expect.element(board).toHaveAttribute("data-sketch-phase", "idle");
  await vi.waitFor(() => {
    expect(ink(0.5, 0.35)).toBe(false);
    expect(ink(0.3, 0.35)).toBe(true);
  });
  await userEvent.click(screen.getByRole("button", { name: labels["sketch.undo"], exact: true }));
  await vi.waitFor(() => expect(ink(0.5, 0.35)).toBe(true));
});
