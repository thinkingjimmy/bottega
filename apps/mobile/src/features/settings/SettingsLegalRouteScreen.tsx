// bottega: Pick the website locale matching the app.
import { useGT, useLocale } from "gt-react-native";
import { SettingsLegalDocumentRouteScreen } from "./components/SettingsLegalDocumentRouteScreen";
// bottega: Only published legal paths are accepted.
import { privacyPolicyUrl } from "./lib/legal-document-url";

export function SettingsLegalRouteScreen() {
  const gt = useGT();
  // bottega: Keep the policy readable without site navigation scripts.
  const policy = privacyPolicyUrl(useLocale());
  return (
    <SettingsLegalDocumentRouteScreen
      // bottega: Show the policy directly.
      documentName={gt`Privacy Policy`}
      documentUrl={policy}
    />
  );
}
