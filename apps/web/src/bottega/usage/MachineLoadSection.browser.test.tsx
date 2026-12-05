import type { HostPressure } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { MachineLoadSection } from "./MachineLoadSection";

const GB = 1024 ** 3;
const snapshot = {
  sampledAt: 0,
  cpuUtilization: 0.18,
  cpuCount: 10,
  totalMemoryBytes: 32 * GB,
  availableMemoryBytes: 16 * GB,
  diskFreeBytes: 40 * GB,
  diskTotalBytes: 200 * GB,
};

it("puts each gauge's share in its title, the detail beside it, and the bar under both", async () => {
  await using _screen = await render(
    <MachineLoadSection snapshot={snapshot} pressure={undefined} />,
  );
  await expect.element(page.getByText("CPU · 18%")).toBeVisible();
  await expect.element(page.getByText("10 CPUs")).toBeVisible();
  await expect.element(page.getByText("Memory · 50%")).toBeVisible();
  await expect.element(page.getByText("Disk · 80%")).toBeVisible();
  await expect.element(page.getByText(/40.*GB free/)).toBeVisible();
});

it("says why a strained machine slows its agents", async () => {
  await using _screen = await render(
    <MachineLoadSection
      snapshot={snapshot}
      pressure={{ cpu: "none", memory: "severe", disk: "none" } as unknown as HostPressure}
    />,
  );
  await expect
    .element(page.getByText("Agents keep waiting while the system frees up memory."))
    .toBeVisible();
});
