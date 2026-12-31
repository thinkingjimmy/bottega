/**
 * [INPUT]: Device permissions for the current account and the private policy reader.
 * [OUTPUT]: Settings rows for the policy and withdrawal of AI permission.
 * [POS]: Mobile settings, next to About and diagnostics.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react-native";
import { useSyncExternalStore } from "react";
import * as Dialog from "../../../components/ui/Dialog";
import { SettingsRow } from "../../settings/components/SettingsRow";
import { aiSharing } from "./aiSharing";

export function PrivacyRows() {
  const gt = useGT();
  const granted = useSyncExternalStore(aiSharing.subscribe, aiSharing.hasGrants);
  return (
    <>
      <SettingsRow
        icon="doc.text"
        label={gt`Privacy Policy`}
        separated
        fullScreenTarget="SettingsLegal"
      />
      {granted && (
        <SettingsRow
          icon="shield.slash"
          label={gt`Revoke AI sharing`}
          separated
          onPress={() => {
            void Dialog.confirm({
              title: gt`Revoke AI sharing?`,
              message: gt`This device will ask again before sending new requests from this account. This does not erase data already sent or stop tasks on the computer. Manage dictation and read aloud in Voice.`,
              confirmText: gt`Revoke`,
              destructive: true,
              onConfirm: aiSharing.revoke,
            });
          }}
        />
      )}
    </>
  );
}
