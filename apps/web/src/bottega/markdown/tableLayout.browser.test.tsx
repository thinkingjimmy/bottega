/**
 * [INPUT]: Markdown tables with short data, long text, and horizontal scrolling.
 * [OUTPUT]: Browser coverage of content sizing, pinning, and table image export.
 * [POS]: Shared Markdown layout tests against the production renderer and styles.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import ChatMarkdown from "../../components/ChatMarkdown";
import "../../index.css";

function renderText(text: string) {
  return render(<ChatMarkdown cwd={undefined} text={text} />);
}

function lineCount(element: Element): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
}

describe("ChatMarkdown table layout", () => {
  const source =
    "| App | 数量 | 保留接口 | 移除写接口 |\n| --- | --- | --- | --- |\n| Mail | **331 → 142** | listMessageAttachments | removeMessageAttachments |";

  it.each(["云盘（团队共享文件与跨设备同步）", "cloudStorageWithCrossDeviceSync"])(
    "leaves room for descriptions beside an unsampled long label %s",
    async (label) => {
      const filler = [
        "| 换了设备之后，之前创建的邮件草稿不见了。 | 共享邮箱服务 | 已修复 |",
        "| 修改会议时间后，其他人的日历里仍然显示原来的时间。 | 共享日历服务 | 排查中 |",
        "| 文档预览里的字体和下载后的字体不同。 | 共享文档服务 | 已修复 |",
      ];
      // Row 95 (index 94) of 100 sits past the 32-row sample and after dozens of >10-unit labels.
      const rows = Array.from({ length: 100 }, (_, i) =>
        i === 94
          ? `| 上传文件时遇到网络中断，恢复连接后需要重新开始。 | ${label} | 已修复 |`
          : filler[i % filler.length]!,
      );
      const text = ["| 用户遇到的问题 | 服务名称 | 状态 |", "| --- | --- | --- |", ...rows].join(
        "\n",
      );
      await using screen = await renderText(text);
      screen.container.style.width = "728px";
      const table = screen.container.querySelector("table")!;
      const cells = table.rows[0]!.cells;
      await vi.waitFor(() => expect(cells[0]!.offsetWidth).toBeGreaterThan(table.offsetWidth / 2));
      expect(cells[1]!.offsetWidth).toBeLessThan(table.offsetWidth / 4);
      expect(table.offsetWidth).toBeLessThanOrEqual(screen.container.clientWidth);
    },
  );

  it("sizes completed rows, discards stale widths on updates, and remeasures when fonts change", async () => {
    const rows = [
      ["Mail", "Read mail and sort messages by date"],
      ["Cal", "Check free time and view meeting notes"],
      ["Docs", "Search files and open recent versions"],
      ["crossDeviceSharedStorageService", "Inspect file contents and restore revisions"],
    ];
    const message = (streaming: boolean, reverse: boolean) => {
      const text = [
        "| A | B |",
        "| --- | --- |",
        ...rows.map(([a, b]) => (reverse ? `| ${b} | ${a} |` : `| ${a} | ${b} |`)),
      ].join("\n");
      return <ChatMarkdown cwd={undefined} text={text} isStreaming={streaming} />;
    };
    const root = document.documentElement;
    const previousFont = root.style.getPropertyValue("--font-sans");
    onTestFinished(() => {
      if (previousFont) root.style.setProperty("--font-sans", previousFont);
      else root.style.removeProperty("--font-sans");
    });
    root.style.setProperty("--font-sans", "Arial, sans-serif");
    await using screen = await render(message(true, false));
    screen.container.style.width = "360px";
    const firstWidth = () => screen.container.querySelector("th")!.getBoundingClientRect().width;
    const nativeWidth = firstWidth();
    await screen.rerender(message(false, false));
    expect(firstWidth()).toBeLessThan(nativeWidth);
    await screen.rerender(message(false, true));
    expect(firstWidth()).toBeGreaterThan(screen.container.clientWidth / 2);

    // Font changes while hidden invalidate cached widths so reopening remeasures cleanly.
    screen.container.style.width = "620px";
    const label = screen.container.querySelector("tbody tr:last-child td:last-child")!;
    await vi.waitFor(() => expect(lineCount(label)).toBe(1));
    screen.container.style.display = "none";
    root.style.setProperty("--font-sans", "Courier, monospace");
    await Promise.resolve();
    screen.container.style.display = "";
    await vi.waitFor(() => expect(lineCount(label)).toBeGreaterThan(1));
    expect(firstWidth()).toBeGreaterThan(screen.container.clientWidth / 2);
  });

  it("keeps short headings, dates, and numeric changes intact while letting long headings and labels wrap", async () => {
    await using screen = await renderText(
      [
        "| 名称 | 当前 状态 | 价格 (元) | 현재 상태 | 时间 | 接口权限变更与回滚方案说明 | 说明 |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        "| 企业跨设备共享文件管理与同步服务 | 1,200 → 3,400 | 99 | OK | 2026-12-23 10:30 | 已启用 | 更新文件同步服务后可以在多台设备之间共享文档。 |",
        "| 文档同步服务 | 12:30 PM | 199 | OK | Dec 23, 2026 | 排查中 | 修改会议时间后可以在多个终端同步最新日程状态。 |",
        "| 邮件网关服务 | 2026-12-23T10:30:00.000Z | 299 | OK | 23 Dec 2026 | 已完成 | 收到新邮件后自动按规则归档并保留全部原始附件。 |",
      ].join("\n"),
    );
    screen.container.style.width = "400px";
    const table = screen.container.querySelector("table")!;
    const headers = table.rows[0]!.cells;
    await vi.waitFor(() => expect(lineCount(table.rows[1]!.cells[0]!)).toBeGreaterThan(1));
    expect(lineCount(headers[1]!)).toBe(1);
    expect(lineCount(headers[2]!)).toBe(1);
    expect(lineCount(headers[3]!)).toBe(1);
    expect(lineCount(headers[5]!)).toBeGreaterThan(1);
    expect(lineCount(table.rows[1]!.cells[1]!)).toBe(1);
    expect(lineCount(table.rows[1]!.cells[4]!)).toBe(1);
    expect(lineCount(table.rows[2]!.cells[1]!)).toBe(1);
    expect(lineCount(table.rows[2]!.cells[4]!)).toBe(1);
    expect(lineCount(table.rows[3]!.cells[1]!)).toBe(1);
    expect(lineCount(table.rows[3]!.cells[4]!)).toBe(1);
  });

  it("pins the first column until it exceeds 30% of the viewport and keeps short changes intact", async () => {
    await using screen = await renderText(source);
    screen.container.style.width = "320px";
    const table = screen.container.querySelector("table")!;
    const viewport = table.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
    const first = table.rows[1]!.cells[0]!;
    const left = () => first.getBoundingClientRect().left - viewport.getBoundingClientRect().left;
    expect(lineCount(screen.container.querySelector("td strong")!)).toBe(1);
    viewport.scrollLeft = viewport.scrollWidth;
    expect(viewport.scrollLeft).toBeGreaterThan(0);
    await vi.waitFor(() => expect(left()).toBeCloseTo(0, 0));

    screen.container.style.width = `${first.offsetWidth * 3}px`;
    await vi.waitFor(() => expect(left()).toBeLessThan(0));
  });

  it("pins and exports the same PNG even when a first cell has opposite text direction", async () => {
    const { renderTablePng } = await import("../../components/chat/tablePng");
    const mixedSource =
      "| App | 数量 | 保留接口 | 移除写接口 |\n| --- | --- | --- | --- |\n| مرحبا | **331 → 142** | listMessageAttachments | removeMessageAttachments |";
    await using screen = await renderText(mixedSource);
    screen.container.style.width = "320px";
    const table = screen.container.querySelector("table")!;
    const viewport = table.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
    const rtlCell = table.rows[1]!.cells[0]!;
    rtlCell.dir = "rtl";
    viewport.scrollLeft = viewport.scrollWidth;
    await vi.waitFor(() => {
      expect(getComputedStyle(table.rows[0]!.cells[0]!).position).toBe("sticky");
      expect(rtlCell.getBoundingClientRect().left).toBeCloseTo(
        viewport.getBoundingClientRect().left,
        0,
      );
    });
    expect(viewport.scrollLeft).toBeGreaterThan(0);
    const scrolled = await renderTablePng(table);
    viewport.scrollLeft = 0;
    const original = await renderTablePng(table);
    expect(await scrolled.bytes()).toEqual(await original.bytes());
  });
});
