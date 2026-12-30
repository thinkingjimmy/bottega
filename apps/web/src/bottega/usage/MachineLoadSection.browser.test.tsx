import type { HostPressure, HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { MachineLoadSection } from "./MachineLoadSection";

function clearCollapseStorage() {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith("bottega:thread-details-section-collapsed:v1:")) {
      window.localStorage.removeItem(key);
    }
  }
}

function cleanCollapseState() {
  clearCollapseStorage();
  return { [Symbol.dispose]: clearCollapseStorage };
}

const GB = 1024 ** 3;
const snapshot: HostResourcesSnapshot = {
  sampledAt: 0,
  cpuUtilization: 0.18,
  cpuCount: 10,
  totalMemoryBytes: 32 * GB,
  availableMemoryBytes: 16 * GB,
  diskFreeBytes: 40 * GB,
  diskTotalBytes: 200 * GB,
};

const openTooltip = () => document.querySelector('[data-slot="tooltip-popup"][data-open]');

it("reveals capacity details from the keyboard and distinguishes disk waits from CPU load", async () => {
  await using screen = await render(
    <MachineLoadSection
      snapshot={snapshot}
      pressure={{
        cpu: "none",
        memory: "none",
        disk: "none",
        io: "severe",
        diskFreeBytes: null,
        heaviestAgents: [],
      }}
    />,
  );
  const cpu = screen.getByRole("button", { name: /^CPU.*18%/ });
  await expect.element(cpu).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByText("Disk I/O waits")).toBeVisible();
  await expect
    .element(screen.getByText("Some tasks are waiting for a free CPU."))
    .not.toBeInTheDocument();
  await cpu.click();
  await expect.element(screen.getByText("10 CPUs")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(cpu).toHaveAttribute("aria-expanded", "false");
  await screen.getByRole("button", { name: /Memory.*50%/ }).click();
  await expect.element(screen.getByText(/16.*GB \/ 32.*GB/)).toBeVisible();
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

it("shows total capacity, disk count, and per-disk breakdown with Bottega's volume on hover", async () => {
  const multiDiskSnapshot: HostResourcesSnapshot = {
    ...snapshot,
    disks: [
      {
        mount: "/",
        label: "Macintosh HD",
        freeBytes: 40 * GB,
        totalBytes: 200 * GB,
        isT3Storage: true,
      },
      {
        mount: "/Volumes/External",
        label: "Samsung T7",
        freeBytes: 200 * GB,
        totalBytes: 500 * GB,
      },
    ],
  };
  await using screen = await render(
    <MachineLoadSection
      snapshot={multiDiskSnapshot}
      pressure={
        {
          cpu: "none",
          memory: "none",
          io: "none",
          disk: "severe",
          diskFreeBytes: 2 * GB,
          heaviestAgents: [],
        } satisfies HostPressure
      }
    />,
  );
  const diskRow = page.elementLocator(
    screen.container.querySelector('[data-machine-load-disk="true"]')!,
  );
  await userEvent.hover(diskRow);
  await vi.waitFor(() => {
    const text = openTooltip()?.textContent ?? "";
    expect(text).toContain("Almost out of disk space");
    expect(text).toContain("2 disks");
    expect(text).toContain("Macintosh HDBottega");
    expect(text).toContain("Samsung T7");
  });
});

it("shows single-disk summary on hover when one volume matches the gauge", async () => {
  const singleDiskSnapshot: HostResourcesSnapshot = {
    ...snapshot,
    disks: [
      {
        mount: "/",
        label: "Macintosh HD",
        freeBytes: 40 * GB,
        totalBytes: 200 * GB,
        isT3Storage: true,
      },
    ],
  };
  await using screen = await render(
    <MachineLoadSection snapshot={singleDiskSnapshot} pressure={undefined} />,
  );
  const diskRow = page.elementLocator(
    screen.container.querySelector('[data-machine-load-disk="true"]')!,
  );
  await userEvent.hover(diskRow);
  await vi.waitFor(() => {
    const text = openTooltip()?.textContent ?? "";
    expect(text).toContain("1 disk · Macintosh HD");
    expect(text).toContain("80% used");
  });
});

it("collapses to a single header row displaying CPU, memory, and disk percentages together", async () => {
  using _collapse = cleanCollapseState();
  await using screen = await render(
    <div style={{ width: 280 }}>
      <MachineLoadSection snapshot={snapshot} pressure={undefined} collapsible />
    </div>,
  );

  const toggle = screen.getByRole("button", { name: /Machine load/ });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByRole("button", { name: /^CPU.*18%/ })).toBeVisible();

  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByRole("button", { name: /^CPU.*18%/ })).not.toBeInTheDocument();
  await expect.element(screen.getByText("18%")).toBeVisible();
  await expect.element(screen.getByText("50%")).toBeVisible();
  await expect.element(screen.getByText("80%")).toBeVisible();
  expect(
    screen.container.querySelector('[aria-label="CPU 18% · Memory 50% · Disk 80%"]'),
  ).not.toBeNull();

  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByRole("button", { name: /^Disk.*80%/ })).toBeVisible();
});
