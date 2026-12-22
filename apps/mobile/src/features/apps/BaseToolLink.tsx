/**
 * [INPUT]: A projected Base database tool item, its scoped thread identifiers, and an icon tint color.
 * [OUTPUT]: A compact native work-log link button that opens the verified Base table or record route.
 * [POS]: Mobile counterpart of web BaseToolAction for direct record navigation from tool rows.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useNavigation } from "@react-navigation/native";
import { baseRouteForTool } from "@t3tools/client-runtime/work-log/tool-presentation";
import {
  BOTTEGA_BASE_APP_ID,
  type EnvironmentId,
  type OrchestrationV2TurnItem,
  type ThreadId,
} from "@t3tools/contracts";
import { baseTableFromRoute } from "@t3tools/contracts/baseRoutes";
import { useGT } from "gt-react-native";
import { useMemo } from "react";
import { type ColorValue, Pressable } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { useQuietThreadShell } from "../../state/entities";

export function BaseToolWorkLogLink({
  item,
  environmentId,
  threadId,
  iconColor,
}: {
  readonly item: OrchestrationV2TurnItem;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly iconColor: ColorValue;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const route = baseRouteForTool(item);
  const threadRef = useMemo(() => ({ environmentId, threadId }), [environmentId, threadId]);
  const thread = useQuietThreadShell(route !== undefined ? threadRef : null);
  if (route === undefined || !thread) return null;
  const title = baseTableFromRoute(route);
  const label = title ? gt`Open ${{ title }} in Base` : gt`Open in Base`;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      hitSlop={6}
      className="size-7 shrink-0 items-center justify-center rounded-md active:bg-subtle"
      onPress={() => {
        navigation.navigate("BottegaApp", {
          environmentId,
          projectId: thread.projectId,
          appId: BOTTEGA_BASE_APP_ID,
          route,
        });
      }}
    >
      <SymbolView name="tablecells" size={12} tintColor={iconColor} type="monochrome" />
    </Pressable>
  );
}
