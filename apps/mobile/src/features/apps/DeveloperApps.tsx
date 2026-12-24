/**
 * [INPUT]: Local tab preferences and the inherited Pull Requests and Issues views.
 * [OUTPUT]: Opt-in navigation entries for the two developer apps.
 * [POS]: The collapsed developer section on the mobile projects home.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { toggleNavigationTabVisibility } from "../layout/workspace/navigation-tab-order";
import { useHiddenNavigationTabs } from "../layout/workspace/navigation-tabs";

export function DeveloperApps() {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const hidden = useHiddenNavigationTabs();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const save = useAtomCommand(saveMobilePreferences);
  const ready = AsyncResult.isSuccess(preferences) && !preferences.waiting;
  const entries = [
    { id: "pullRequests", label: gt`Pull requests` },
    { id: "issues", label: gt({ context: "screen title, list of issues" })`Issues` },
  ] as const;
  return (
    <View className="rounded-2xl border border-border px-3">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        className="min-h-12 justify-center"
      >
        <AppText className="font-t3-semibold text-foreground">{gt`Developer tools`}</AppText>
      </Pressable>
      {open
        ? entries.map(({ id, label }) => (
            <View key={id} className="flex-row flex-wrap items-center justify-between gap-2 pb-2">
              <AppText className="text-foreground">{label}</AppText>
              <Button
                label={hidden.includes(id) ? gt`Add to navigation` : gt`Remove from navigation`}
                size="compact"
                disabled={!ready}
                onPress={() =>
                  void save({
                    transform: (current) => ({
                      hiddenNavigationTabs: toggleNavigationTabVisibility(
                        current.hiddenNavigationTabs,
                        id,
                      ),
                    }),
                  })
                }
              />
            </View>
          ))
        : null}
    </View>
  );
}
