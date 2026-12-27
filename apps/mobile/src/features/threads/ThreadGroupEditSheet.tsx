import { useAtomValue } from "@effect/atom-react";
import type { StaticScreenProps } from "@react-navigation/native";
import { groupIconSvg } from "@t3tools/client-runtime/thread-group-editor";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { ProjectIconColor, ProjectIconOverride } from "@t3tools/contracts/project";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { PROJECT_ICON_COLORS } from "@t3tools/shared/mobileTheme";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { View } from "react-native";
import { SvgXml } from "react-native-svg";

import { ProjectIconGlyphView } from "../../components/ProjectFavicon";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { mobilePreferencesAtom } from "../../state/preferences";
// bottega: Delegate the edit group sheet to Bottega's decoupled icon editor module.
import { BottegaThreadGroupEditSheet } from "../apps/BottegaThreadGroupEditSheet";
import { THREAD_LIST_GROUP_INSETS } from "./thread-list-row-appearance";

export function ThreadGroupTint(props: {
  readonly color: ProjectIconColor;
  readonly heading?: boolean;
  readonly end: boolean;
}) {
  const { colorScheme } = useControlTheme();
  const enabled = useAtomValue(
    mobilePreferencesAtom,
    (prefs) => AsyncResult.isSuccess(prefs) && prefs.value.sidebarThreadGroupTint === true,
  );
  // bottega: Thread group background tint stays hidden until Bottega decides on the feature.
  return !isHidden("thread-group-background-tint") && enabled ? (
    <View
      pointerEvents="none"
      className="absolute inset-y-0"
      style={{
        opacity: colorScheme === "dark" ? 0.1 : 0.08,
        left: 8 - THREAD_LIST_GROUP_INSETS.marginLeft,
        right: props.heading ? 8 : 8 - THREAD_LIST_GROUP_INSETS.marginLeft,
        backgroundColor: PROJECT_ICON_COLORS[props.color],
        borderTopLeftRadius: props.heading ? 10 : 0,
        borderTopRightRadius: props.heading ? 10 : 0,
        borderBottomLeftRadius: props.end ? 10 : 0,
        borderBottomRightRadius: props.end ? 10 : 0,
      }}
    />
  ) : null;
}

export function ThreadGroupIcon({ icon, size }: { icon: ProjectIconOverride; size: number }) {
  return icon.kind === "lucide" ? (
    <SvgXml xml={groupIconSvg(icon)} width={size} height={size} />
  ) : (
    <ProjectIconGlyphView glyph={icon} size={size} />
  );
}

export function ThreadGroupEditSheet({ route }: StaticScreenProps<ThreadGroup>) {
  // bottega: Delegate to Bottega's decoupled icon editor sheet so tab browsing never overwrites icons.
  return <BottegaThreadGroupEditSheet group={route.params} Icon={ThreadGroupIcon} />;
}
