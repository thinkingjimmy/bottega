/**
 * [INPUT]: A locally retained Base reference and a guarded composer removal action.
 * [OUTPUT]: The scope of the current draft, without loading or copying selected rows.
 * [POS]: Native detail sheet for a reference that has no chat attachment payload.
 * [PROTOCOL]: Update this header when making changes.
 */
import { baseSelectionLabel, inspectBaseDraft } from "@t3tools/client-runtime/bottega/base-access";
import { useEffect, useState } from "react";
import { useGT } from "gt-react-native";
import { ScrollView } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Sheet } from "../../../components/ui/Sheet";
import { ScopeText } from "./ScopeText";

export function BaseDraftSheet({
  contextId,
  onClose,
  onRemove,
}: {
  contextId: string;
  onClose: () => void;
  onRemove?: (() => void) | undefined;
}) {
  const gt = useGT();
  const [scope, setScope] = useState<Awaited<ReturnType<typeof inspectBaseDraft>> | "offline">();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resolve this draft only while its details are open.
  useEffect(() => {
    let active = true;
    void inspectBaseDraft(contextId).then(
      (value) => {
        if (active) setScope(value);
      },
      () => {
        if (active) setScope("offline");
      },
    );
    return () => {
      active = false;
    };
  }, [contextId]);
  return (
    <Sheet title={gt`Base`} onClose={onClose}>
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pb-6"
        contentInsetAdjustmentBehavior="automatic"
      >
        <AppText className="text-foreground">{baseSelectionLabel(contextId, "detail")}</AppText>
        {scope && scope !== "offline" ? (
          <ScopeText {...scope} />
        ) : (
          <AppText>
            {scope === null
              ? gt`Remove the Base selection and select it again before sending.`
              : scope === "offline"
                ? gt`Could not verify access. Try again when connected.`
                : gt`Opening Base…`}
          </AppText>
        )}
        {onRemove ? (
          <Button label={gt`Remove from draft`} tone="secondary" fullWidth onPress={onRemove} />
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
