/**
 * [INPUT]: App identifiers, runtime errors, and the SDK call summaries attached to each report.
 * [OUTPUT]: In-memory error history with deduplication and rate limits, and the calls that led to the newest error.
 * [POS]: AppRegistry owns one instance for the lifetime of the host.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppErrorReport, AppErrorsResult, AppRef } from "@t3tools/contracts/bottega";

const appKey = ({ projectId, appId }: AppRef) => JSON.stringify([projectId, appId]);

export function makeAppErrors() {
  const histories = new Map<
    string,
    {
      errors: Array<{ report: AppErrorReport; fingerprint: string; receivedAt: number }>;
      recentCalls: AppErrorsResult["recentCalls"];
      acceptedAt: number[];
    }
  >();

  function history(ref: AppRef) {
    const key = appKey(ref);
    const stored = histories.get(key);
    if (stored !== undefined) return stored;
    const created = { errors: [], recentCalls: [], acceptedAt: [] };
    histories.set(key, created);
    return created;
  }

  return {
    report(
      ref: AppRef,
      report: AppErrorReport,
      recentCalls: AppErrorsResult["recentCalls"],
      now: number,
    ) {
      const record = history(ref);
      const { at: _at, ...content } = report;
      const fingerprint = JSON.stringify(content);
      if (
        record.errors.some(
          (item) => now - item.receivedAt < 5_000 && item.fingerprint === fingerprint,
        )
      ) {
        return false;
      }
      record.acceptedAt = record.acceptedAt.filter((time) => now - time < 60_000);
      if (record.acceptedAt.length >= 20) return false;
      record.acceptedAt.push(now);
      record.errors.unshift({ report, fingerprint, receivedAt: now });
      record.errors.length = Math.min(record.errors.length, 50);
      record.recentCalls = recentCalls;
      return true;
    },
    get(ref: AppRef): AppErrorsResult {
      const record = histories.get(appKey(ref));
      return {
        errors: record?.errors.map(({ report }) => report) ?? [],
        recentCalls: record ? [...record.recentCalls] : [],
      };
    },
    ignore(ref: AppRef) {
      const record = histories.get(appKey(ref));
      if (!record) return;
      record.errors.length = 0;
      record.recentCalls = [];
    },
    clear(ref: AppRef) {
      histories.delete(appKey(ref));
    },
  };
}
