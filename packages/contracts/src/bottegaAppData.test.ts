/**
 * [INPUT]: DST calendar-day UTC boundary helpers and AppData / retention / transaction schemas.
 * [OUTPUT]: Unit tests covering 23-hour spring-forward and 25-hour fall-back DST transitions, retention cutoff dates, and contract validation.
 * [POS]: Unit tests for packages/contracts/src/bottegaAppData.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";
import {
  AppDataCreateInput,
  calendarDayKeyForInstant,
  calendarDayRangeUtc,
  isValidIanaTimeZone,
  ProjectDbRetentionPolicy,
  ProjectDbTransactionOptions,
  retentionCutoffUtc,
  todayAndYesterdayRangesUtc,
} from "./bottegaAppData.ts";

const isTransactionOptions = Schema.is(ProjectDbTransactionOptions);
const isRetentionPolicy = Schema.is(ProjectDbRetentionPolicy);
const isAppDataCreateInput = Schema.is(AppDataCreateInput);

describe("bottegaAppData calendar & DST boundaries", () => {
  it("computes exact 23-hour spring-forward and 25-hour fall-back ranges for America/New_York", () => {
    // 2026-03-08 is US spring-forward (23 hours: 05:00Z -> 04:00Z)
    const spring = calendarDayRangeUtc("2026-03-08", "America/New_York");
    expect(spring).toEqual({
      startUtc: "2026-03-08T05:00:00.000Z",
      endUtc: "2026-03-09T04:00:00.000Z",
    });
    expect(Date.parse(spring.endUtc) - Date.parse(spring.startUtc)).toBe(23 * 3_600_000);

    // 2026-11-01 is US fall-back (25 hours: 04:00Z -> 05:00Z)
    const fall = calendarDayRangeUtc("2026-11-01", "America/New_York");
    expect(fall).toEqual({
      startUtc: "2026-11-01T04:00:00.000Z",
      endUtc: "2026-11-02T05:00:00.000Z",
    });
    expect(Date.parse(fall.endUtc) - Date.parse(fall.startUtc)).toBe(25 * 3_600_000);
  });

  it("computes consistent calendar day keys and yesterday boundaries regardless of host timezone", () => {
    const instant = Date.parse("2026-12-25T12:00:00.000Z");
    expect(calendarDayKeyForInstant(instant, "America/New_York")).toBe("2026-12-25");
    expect(calendarDayKeyForInstant(instant, "Asia/Shanghai")).toBe("2026-12-25");

    const ny = todayAndYesterdayRangesUtc(instant, "America/New_York");
    expect(ny.dayKey).toBe("2026-12-25");
    expect(ny.yesterdayRangeUtc).toEqual({
      startUtc: "2026-12-24T05:00:00.000Z",
      endUtc: "2026-12-25T05:00:00.000Z",
    });

    // At 02:00Z on Dec 25 it is still Dec 24 in New York, so "yesterday" is Dec 23.
    const lateEveningNy = todayAndYesterdayRangesUtc(
      Date.parse("2026-12-25T02:00:00.000Z"),
      "America/New_York",
    );
    expect(lateEveningNy.dayKey).toBe("2026-12-24");
    expect(lateEveningNy.yesterdayRangeUtc).toEqual({
      startUtc: "2026-12-23T05:00:00.000Z",
      endUtc: "2026-12-24T05:00:00.000Z",
    });
  });

  it("computes keepDays cutoff as local midnight of (today - (keepDays - 1))", () => {
    const now = Date.parse("2026-12-25T18:30:00.000Z");
    expect(retentionCutoffUtc(now, "America/New_York", 1)).toBe("2026-12-25T05:00:00.000Z");
    expect(retentionCutoffUtc(now, "America/New_York", 7)).toBe("2026-12-19T05:00:00.000Z");
  });

  it("validates IANA time zones, transactions, retention policies, and appData create inputs", () => {
    expect(isValidIanaTimeZone("America/New_York")).toBe(true);
    expect(isValidIanaTimeZone("UTC")).toBe(true);
    expect(isValidIanaTimeZone("Mars/Olympus_Mons")).toBe(false);

    expect(
      isTransactionOptions({
        steps: [
          { sql: "SELECT 1", readOnly: true },
          { sql: "INSERT INTO t VALUES (?)", params: ["a"], onZeroChanges: "stop" },
        ],
      }),
    ).toBe(true);
    expect(isTransactionOptions({ steps: [] })).toBe(false);

    expect(
      isRetentionPolicy({
        table: "items",
        keyColumn: "id",
        timeColumn: "last_seen_at",
        timeZone: "America/New_York",
        keepDays: 30,
        maxRows: 5000,
      }),
    ).toBe(true);
    expect(
      isRetentionPolicy({
        table: "items",
        keyColumn: "id",
        timeColumn: "last_seen_at",
        timeZone: "Not/A_Zone",
        keepDays: 30,
        maxRows: null,
      }),
    ).toBe(false);

    expect(
      isAppDataCreateInput({
        appId: "x-reader",
        name: "X Reading History",
        timeZone: "America/New_York",
      }),
    ).toBe(true);
    expect(
      isAppDataCreateInput({
        dataId: "../escape",
        appId: "x-reader",
        name: "Bad",
      }),
    ).toBe(false);
  });
});
