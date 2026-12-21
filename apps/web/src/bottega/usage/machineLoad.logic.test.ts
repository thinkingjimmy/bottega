/**
 * [INPUT]: Synthetic host disk snapshots covering single-disk, multi-disk, Windows, and fallback cases.
 * [OUTPUT]: Unit test coverage for summarizeHostStorage and percentOf.
 * [POS]: Unit test beside machineLoad.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import { percentOf, summarizeHostStorage } from "./machineLoad.logic";

const GB = 1024 ** 3;

describe("percentOf", () => {
  it("clamps fractions to 0..100 and rounds", () => {
    expect(percentOf(-0.2)).toBe(0);
    expect(percentOf(0.184)).toBe(18);
    expect(percentOf(0.806)).toBe(81);
    expect(percentOf(1.5)).toBe(100);
  });
});

describe("summarizeHostStorage", () => {
  it("uses Bottega's primary volume totals and sums all positive-size local disks", () => {
    const summary = summarizeHostStorage({
      diskFreeBytes: 40 * GB,
      diskTotalBytes: 200 * GB,
      disks: [
        {
          mount: "C:\\",
          label: "Windows",
          freeBytes: 40 * GB,
          totalBytes: 200 * GB,
          isT3Storage: true,
        },
        {
          mount: "D:\\",
          freeBytes: 300 * GB,
          totalBytes: 1000 * GB,
        },
        {
          mount: "/Volumes/Empty",
          freeBytes: 0,
          totalBytes: 0,
        },
      ],
    });

    expect(summary).toEqual({
      primary: {
        freeBytes: 40 * GB,
        usedBytes: 160 * GB,
        totalBytes: 200 * GB,
        usedPercent: 80,
      },
      primarySource: "bottega",
      disks: [
        {
          mount: "C:\\",
          displayName: "Windows (C:)",
          freeBytes: 40 * GB,
          usedBytes: 160 * GB,
          totalBytes: 200 * GB,
          usedPercent: 80,
          isBottegaStorage: true,
        },
        {
          mount: "D:\\",
          displayName: "D:",
          freeBytes: 300 * GB,
          usedBytes: 700 * GB,
          totalBytes: 1000 * GB,
          usedPercent: 70,
          isBottegaStorage: false,
        },
      ],
      combined: {
        freeBytes: 340 * GB,
        usedBytes: 860 * GB,
        totalBytes: 1200 * GB,
        usedPercent: 72,
      },
    });
  });

  it("falls back to summed local disks when primary volume stats are unavailable", () => {
    const summary = summarizeHostStorage({
      diskFreeBytes: null,
      diskTotalBytes: null,
      disks: [
        { mount: "/", label: "Macintosh HD", freeBytes: 100 * GB, totalBytes: 500 * GB },
        { mount: "/Volumes/External", freeBytes: 250 * GB, totalBytes: 500 * GB },
      ],
    });

    expect(summary).toMatchObject({
      primary: {
        freeBytes: 350 * GB,
        usedBytes: 650 * GB,
        totalBytes: 1000 * GB,
        usedPercent: 65,
      },
      primarySource: "disks",
      combined: {
        freeBytes: 350 * GB,
        usedBytes: 650 * GB,
        totalBytes: 1000 * GB,
        usedPercent: 65,
      },
    });
    expect(summary?.disks.map((disk) => disk.displayName)).toEqual([
      "Macintosh HD",
      "/Volumes/External",
    ]);
  });

  it("returns null when neither primary stats nor positive-size disks exist", () => {
    expect(
      summarizeHostStorage({
        diskFreeBytes: null,
        diskTotalBytes: null,
        disks: [{ mount: "/empty", freeBytes: 0, totalBytes: 0 }],
      }),
    ).toBeNull();
  });
});
