/**
 * [INPUT]: Verified feedback, its source artifact card, and the active environment.
 * [OUTPUT]: The native feedback note, context controls, and artifact preview link or access notice.
 * [POS]: Renders context inside user bubbles and reopens original cards from the work log.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  artifactFeedbackEntryText,
  artifactFeedbackMoreLabel,
  artifactFeedbackSelectionDetails,
  artifactFeedbackSelectionLabel,
  type ArtifactFeedbackPresentation,
} from "@t3tools/client-runtime/user-message";
import { AuthPreviewOperateScope, type EnvironmentId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { Keyboard, Pressable, StyleSheet, View, type TextStyle } from "react-native";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { Menu } from "../../../components/ui/Menu";
import { cn } from "../../../lib/cn";
import { tryCopyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { useQuietThreadShell } from "../../../state/entities";
import { previewEnvironment } from "../../../state/preview";
import { useEnvironmentScope, useEnvironmentScopeDenied } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";

type Selection = NonNullable<
  Extract<ArtifactFeedbackPresentation["entries"][number], { kind: "note" }>["selection"]
>;

const styles = StyleSheet.create({
  feedbackControl: { minWidth: 44, minHeight: 44 },
});

export function ArtifactPreviewLink(props: {
  readonly environmentId: EnvironmentId;
  readonly source: ArtifactFeedbackPresentation["sourceCard"];
  readonly title: string;
  readonly inMessage?: boolean;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const open = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const scope = props.source ? scopeThreadRef(props.environmentId, props.source.threadId) : null;
  const sourceThread = useQuietThreadShell(scope);
  const environmentId = scope?.environmentId ?? null;
  const canOpen = useEnvironmentScope(environmentId, AuthPreviewOperateScope);
  const accessDenied = useEnvironmentScopeDenied(
    props.inMessage ? environmentId : null,
    AuthPreviewOperateScope,
  );
  const opening = useRef(false);
  const content = (
    <>
      <SymbolView
        name={{ ios: "rectangle.split.2x1", android: "desktop_windows" }}
        size={14}
        accessible={false}
        tintColorClassName={
          props.inMessage ? "accent-user-bubble-foreground-muted" : "accent-foreground-muted"
        }
      />
      <Text
        className={cn(
          "min-w-0 shrink font-t3-medium",
          props.inMessage ? "text-xs text-user-bubble-foreground-muted" : "text-sm text-foreground",
        )}
      >
        {props.title}
      </Text>
    </>
  );
  if (!props.source || !canOpen) {
    return (
      <View className="min-w-0 max-w-full">
        <View className="min-w-0 flex-row items-center gap-1.5">{content}</View>
        {accessDenied ? (
          <Text className="mt-0.5 text-xs text-user-bubble-foreground-muted">
            {gt("You need preview access to open this artifact.")}
          </Text>
        ) : null}
      </View>
    );
  }
  const source = props.source;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt("Open artifact {title}", { title: props.title })}
      className="max-w-full flex-row items-center gap-1.5 active:opacity-70"
      style={styles.feedbackControl}
      onPress={async () => {
        if (opening.current) return;
        opening.current = true;
        const threadId =
          (sourceThread?.lineage.sideChat ? sourceThread.lineage.parentThreadId : null) ??
          source.threadId;
        const result = await open({
          environmentId: props.environmentId,
          input: {
            threadId,
            artifactThreadId: source.threadId,
            artifactItemId: source.itemId,
            runtime: "server",
          },
        });
        opening.current = false;
        if (result._tag === "Success") {
          Keyboard.dismiss();
          navigation.navigate("ThreadBrowserPreview", {
            environmentId: props.environmentId,
            threadId,
            tabId: result.value.tabId,
          });
        } else {
          Dialog.alert(
            gt("Could not open the artifact"),
            gt("The artifact may have been deleted or you may no longer have access."),
          );
        }
      }}
    >
      {content}
    </Pressable>
  );
}

export function ArtifactFeedbackNote(props: {
  readonly text: string;
  readonly copyText: string;
  readonly style: TextStyle;
}) {
  const gt = useGT();
  if (!props.copyText) return <Text style={props.style}>{props.text}</Text>;
  return (
    <Menu
      shouldOpenOnLongPress
      actions={[{ id: "copy", title: gt("Copy message"), image: "doc.on.doc" }]}
      onPressAction={async ({ nativeEvent }) => {
        if (nativeEvent.event === "copy" && !(await tryCopyTextWithHaptic(props.copyText))) {
          Dialog.alert(gt("Could not copy"), gt("Try again."));
        }
      }}
    >
      <Pressable accessibilityLabel={props.text}>
        <Text style={props.style}>{props.text}</Text>
      </Pressable>
    </Menu>
  );
}

function FeedbackDisclosure(props: { readonly label: string; readonly children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View className="min-w-0 max-w-full">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.label}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        className="flex-row items-center gap-1 active:opacity-70"
        style={styles.feedbackControl}
      >
        <Text className="min-w-0 shrink font-t3-medium text-xs text-user-bubble-foreground-muted">
          {props.label}
        </Text>
        <SymbolView
          name={expanded ? "chevron.up" : "chevron.down"}
          size={12}
          tintColorClassName="accent-user-bubble-foreground-muted"
          accessible={false}
        />
      </Pressable>
      {expanded ? (
        <View className="gap-1 border-t border-border pt-1.5">{props.children}</View>
      ) : null}
    </View>
  );
}

function FeedbackSelection({ selection }: { readonly selection: Selection }) {
  const m = useMessages();
  const details = artifactFeedbackSelectionDetails(selection, m);
  if (selection.count === 0) return null;
  const label = artifactFeedbackSelectionLabel(selection, m);
  return details.description ? (
    <FeedbackDisclosure label={label}>
      <Text className="text-xs text-user-bubble-foreground-muted">{details.description}</Text>
      {details.itemLabels ? (
        <Text className="text-xs text-user-bubble-foreground-muted">{details.itemLabels}</Text>
      ) : null}
      {details.shown ? (
        <Text className="text-xs text-user-bubble-foreground-muted">{details.shown}</Text>
      ) : null}
    </FeedbackDisclosure>
  ) : (
    <Text className="text-xs text-user-bubble-foreground-muted">{label}</Text>
  );
}

export function ArtifactFeedbackDetails(props: {
  readonly feedback: ArtifactFeedbackPresentation;
  readonly environmentId: EnvironmentId;
  readonly noteStyle: TextStyle;
}) {
  const gt = useGT();
  const m = useMessages();
  const { feedback } = props;
  const [first, ...more] = feedback.entries;
  return (
    <View className="min-w-0 flex-row flex-wrap items-center gap-x-2.5">
      <ArtifactPreviewLink
        environmentId={props.environmentId}
        source={feedback.sourceCard}
        title={feedback.title}
        inMessage
      />
      {first?.kind === "note" && first.selection ? (
        <FeedbackSelection selection={first.selection} />
      ) : null}
      {more.length > 0 ? (
        <FeedbackDisclosure label={artifactFeedbackMoreLabel(more.length, m)}>
          {more.map((entry, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- The saved receipt fixes the position of each entry.
            <View key={index} className="gap-1">
              <ArtifactFeedbackNote
                text={artifactFeedbackEntryText(entry, m)}
                copyText={entry.kind === "note" ? feedback.copyText : ""}
                style={props.noteStyle}
              />
              {entry.kind === "note" && entry.selection ? (
                <FeedbackSelection selection={entry.selection} />
              ) : null}
            </View>
          ))}
        </FeedbackDisclosure>
      ) : null}
      {feedback.legacyText !== undefined ? (
        <FeedbackDisclosure label={gt("View original legacy message")}>
          <Text selectable className="text-xs text-user-bubble-foreground-muted">
            {feedback.legacyText}
          </Text>
        </FeedbackDisclosure>
      ) : null}
    </View>
  );
}
