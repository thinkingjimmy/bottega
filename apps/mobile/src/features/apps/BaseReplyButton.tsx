/**
 * [INPUT]: A settled reply, its scoped thread, and the project's Base destination.
 * [OUTPUT]: A native conversation button that opens the related table or Base workspace.
 * [POS]: Connects shared Base reply links to the mobile navigation stack.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { baseTableFromRoute } from "@t3tools/contracts/baseRoutes";
import { useGT } from "gt-react-native";
import { useQuietThreadShell } from "../../state/entities";
import { environmentThreadDetails } from "../../state/threads";
import { ResourceOpenButton } from "./ResourceOpenButton";

export function BaseReplyButton({
  threadRef,
  runId,
}: {
  threadRef: ScopedThreadRef;
  runId: RunId;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const reply = useAtomValue(environmentThreadDetails.baseRepliesAtom(threadRef), (replies) =>
    replies.get(runId),
  );
  const thread = useQuietThreadShell(reply && !reply.createdTable ? threadRef : null);
  const projectId = reply?.createdTable?.projectId ?? thread?.projectId;
  if (!reply || !projectId) return null;
  const title = baseTableFromRoute(reply.route);
  const resourceTitle = title ?? gt`Base`;
  const label = gt`Open ${{ title: resourceTitle }}`;
  return (
    <ResourceOpenButton
      icon="tablecells"
      title={title ?? label}
      label={label}
      onPress={() =>
        navigation.navigate("BottegaApp", {
          environmentId: threadRef.environmentId,
          projectId,
          appId: BOTTEGA_BASE_APP_ID,
          route: reply.route,
        })
      }
    />
  );
}
