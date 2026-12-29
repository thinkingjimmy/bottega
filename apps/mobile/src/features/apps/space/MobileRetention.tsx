/**
 * [INPUT]: The dataset's retention policy and the authenticated management session.
 * [OUTPUT]: An explicit preview and a version- and day-bound cleanup confirmation.
 * [POS]: Mobile App management. The source computes impact in its own time zone.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppDataId, ProjectDbRetentionPolicy } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { retentionLimit } from "./mobileAppData.logic";
import { management, refreshAppDataCatalog } from "./spaceAdapter";

export function MobileRetention({
  environmentId,
  dataId,
  policy,
  busy,
  setBusy,
  onApplied,
}: {
  environmentId: EnvironmentId;
  dataId: AppDataId;
  policy: ProjectDbRetentionPolicy;
  busy: boolean;
  setBusy: (state: boolean) => void;
  onApplied: () => void;
}) {
  const gt = useGT();
  const [days, setDays] = useState<string>();
  const [rows, setRows] = useState<string>();
  const close = () => {
    setRows(undefined);
    setDays(undefined);
  };
  const preview = async () => {
    if (busy) return;
    const keepDays = retentionLimit(days ?? "");
    const maxRows = retentionLimit(rows ?? "");
    if (keepDays === undefined || maxRows === undefined) {
      Dialog.alert(gt`Retention policy`, gt`Enter a positive whole number or leave empty.`);
      return;
    }
    const input = { dataId, policy: { ...policy, keepDays, maxRows } };
    setBusy(true);
    try {
      const impact = await management.previewRetentionPolicy(environmentId, input);
      const message = gt`Will delete ${{ rows: impact.rowsToDelete }} rows and ${{ events: impact.eventRowsToDelete }} events.`;
      void Dialog.confirm({
        title: gt`Apply policy`,
        message: policy.table + " · " + policy.timeZone + "\n" + message,
        destructive: impact.rowsToDelete + impact.eventRowsToDelete > 0,
        confirmText: gt`Apply policy`,
        onConfirm: () => {
          setBusy(true);
          void management
            .applyRetentionPolicy(environmentId, {
              ...input,
              source: "user",
              expectedDataVersion: impact.dataVersion,
              expectedDayKey: impact.dayKey,
            })
            .then((result) => {
              if (result.status !== "applied") {
                Dialog.alert(
                  gt`Retention policy`,
                  gt`Data changed while you were previewing. Review the updated counts before applying.`,
                );
                return;
              }
              refreshAppDataCatalog(environmentId);
              onApplied();
              close();
              Dialog.alert(gt`Retention policy`, gt`Updated retention policy.`);
            })
            .catch(() => Dialog.alert(gt`Retention policy`, gt`Could not apply retention policy.`))
            .finally(() => setBusy(false));
        },
      });
    } catch {
      Dialog.alert(gt`Retention policy`, gt`Could not preview retention changes.`);
    } finally {
      setBusy(false);
    }
  };
  if (days === undefined)
    return (
      <Pressable
        accessibilityRole="button"
        className="self-start py-2"
        disabled={busy}
        onPress={() => {
          setDays(String(policy.keepDays ?? ""));
          setRows(String(policy.maxRows ?? ""));
        }}
      >
        <AppText className="text-sm font-t3-medium">{gt`Retention policy`}</AppText>
      </Pressable>
    );
  return (
    <View className="gap-3 rounded-xl border border-border p-3">
      <AppText className="text-sm font-t3-medium">
        {policy.table} · {policy.timeZone}
      </AppText>
      {[
        { label: gt`Keep days`, text: days, set: setDays },
        { label: gt`Maximum rows`, text: rows, set: setRows },
      ].map(({ label, text, set }) => (
        <View key={label} className="gap-1">
          <AppText className="text-xs text-foreground-muted">{label}</AppText>
          <TextInput
            editable={!busy}
            accessibilityLabel={label}
            placeholder={gt`No limit`}
            keyboardType="number-pad"
            value={text}
            onChangeText={set}
            className="rounded-lg border border-border px-3 py-2 text-foreground"
          />
        </View>
      ))}
      <View className="flex-row justify-end gap-5">
        <Pressable accessibilityRole="button" className="py-2" disabled={busy} onPress={close}>
          <AppText>{gt`Cancel`}</AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          className="py-2"
          disabled={busy}
          onPress={() => void preview()}
        >
          <AppText className="font-t3-semibold">{gt`Preview`}</AppText>
        </Pressable>
      </View>
    </View>
  );
}
