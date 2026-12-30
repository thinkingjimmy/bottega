/**
 * [INPUT]: The client’s connected Space catalogs and the current draft owner.
 * [OUTPUT]: A searchable list of visible tables with private draft attachments.
 * [POS]: Shared source picker for iOS, iPadOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */
import { xTableLabel } from "@t3tools/client-runtime/bottega/base-access";
import { useAtomValue } from "@effect/atom-react";
import { pickBaseTable, type BaseCandidate } from "@t3tools/client-runtime/bottega/base-access";
import { EnvironmentId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { formatComposerContextReference } from "@t3tools/shared/composerContextReferences";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { Sheet } from "../../../components/ui/Sheet";
import { useEnvironments } from "../../../state/environments";
import { appendComposerDraftText } from "../../../state/use-composer-drafts";
import { spaceBaseCatalogAtom, spaceAppDataCatalogAtom } from "../space/spaceAdapter";
import { buildBaseSpaceItems } from "../space/spaceScreen.logic";
import { mobileBaseClient } from "./BaseKeyHost";

export type BaseDraft = { key: string; environmentId: EnvironmentId; threadId: ThreadId };
export function useNativeBaseCandidates() {
  const { environments } = useEnvironments();
  const tableMessage = useMessages();
  const apps = useAtomValue(spaceAppDataCatalogAtom);
  const projects = useAtomValue(spaceBaseCatalogAtom);
  const device = (id: string) => environments.find((e) => e.environmentId === id)?.label;
  return [
    ...apps.items.flatMap((t): BaseCandidate[] =>
      t.tableId
        ? [
            {
              id: t.key,
              environmentId: t.environmentId,
              name: t.appId === "x-reader" && t.name === "x_history" ? "X" : t.name,
              tableId: t.tableId,
              target: { kind: "appData", dataId: t.dataId },
              label: [
                device(t.environmentId),
                t.datasetName,
                t.appId === "x-reader" ? xTableLabel(t.name, tableMessage) : t.name,
              ]
                .filter(Boolean)
                .join(" · "),
            },
          ]
        : [],
    ),
    ...buildBaseSpaceItems(projects.catalogs).flatMap((t): BaseCandidate[] =>
      t.tableId
        ? [
            {
              id: t.key,
              environmentId: t.environmentId,
              name: t.tableName,
              tableId: t.tableId,
              target: { kind: "project", projectId: t.projectId },
              label: [device(t.environmentId), t.projectName, t.tableName]
                .filter(Boolean)
                .join(" · "),
            },
          ]
        : [],
    ),
  ];
}
export function NativeSpacePicker({ draft, close }: { draft: BaseDraft; close: () => void }) {
  const gt = useGT();
  const items = useNativeBaseCandidates();
  const [query, search] = useState("");
  const [open, show] = useState(true);
  const [error, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  const filtered = items.filter((c) =>
    c.label.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()),
  );
  const pick = async (item: BaseCandidate) => {
    setBusy(true);
    fail(false);
    try {
      const [mini, pro] = await Promise.all([
        mobileBaseClient(draft.environmentId),
        mobileBaseClient(EnvironmentId.make(item.environmentId)),
      ]);
      const reference = await pickBaseTable(mini, draft.threadId, pro, item);
      appendComposerDraftText(draft.key, " " + formatComposerContextReference(reference) + " ");
      show(false);
    } catch {
      fail(true);
    }
    setBusy(false);
  };
  return (
    <Sheet title={gt`Add from Space`} onClose={close} open={open} androidOpen={open}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-2 p-4"
      >
        <TextInput
          className="min-h-11 rounded-xl bg-subtle px-3 text-foreground"
          accessibilityLabel={gt`Search tables`}
          placeholder={gt`Search tables`}
          value={query}
          onChangeText={search}
          autoCorrect={false}
        />
        {error ? <AppText>{gt`Could not add this table.`}</AppText> : null}
        {filtered.map((t) => (
          <Pressable
            key={t.id}
            disabled={busy}
            accessibilityRole="button"
            className="min-h-11 justify-center rounded-xl px-2 active:bg-subtle"
            onPress={() => void pick(t)}
          >
            <AppText>{t.label}</AppText>
          </Pressable>
        ))}
        {!filtered.length ? <AppText>{gt`No visible tables`}</AppText> : null}
      </ScrollView>
    </Sheet>
  );
}
