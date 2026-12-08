/**
 * [INPUT]: Host display label and computed ConnectionDiagnosis.
 * [OUTPUT]: Compact horizontal action row for copying diagnostics and opening troubleshooting info.
 * [POS]: Bottega-owned action layout mounted by inherited ConnectionDiagnosisDetails.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  type ConnectionDiagnosis,
  connectionDiagnosisText,
} from "@t3tools/client-runtime/connection";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { Button } from "../../../components/ui/Button";
import { copyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";

export function ConnectionDiagnosisActions(props: {
  readonly hostLabel: string;
  readonly diagnosis: ConnectionDiagnosis;
}) {
  const gt = useGT();
  const { diagnosis } = props;
  const { moreInfoUrl } = diagnosis;

  return (
    <View className="flex-row flex-wrap items-center gap-2 pt-0.5">
      <Button
        size="compact"
        label={gt`Copy diagnostics`}
        icon="doc.on.doc"
        onPress={() => {
          copyTextWithHaptic(connectionDiagnosisText(props.hostLabel, diagnosis), {
            target: "connection-diagnostics",
          });
        }}
      />
      {moreInfoUrl ? (
        <Button
          size="compact"
          label={gt`More info`}
          icon="safari"
          tone="secondary"
          onPress={() => void tryOpenExternalUrl(moreInfoUrl)}
        />
      ) : null}
    </View>
  );
}
