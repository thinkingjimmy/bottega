/**
 * [INPUT]: Verified feedback, its source artifact card and type, and the active environment.
 * [OUTPUT]: Native feedback notes, context controls, inline bubble links, and outlined timeline artifact cards that open on this device when the preview tunnel is available.
 * [POS]: Renders context inside user bubbles and matches desktop artifact cards in the mobile work log.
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
import { AuthPreviewOperateScope, AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import * as Option from "effect/Option";
import { useGT, useMessages } from "gt-react-native";
import { use, useRef, useState, type ReactNode } from "react";
import { Keyboard, Pressable, StyleSheet, View, type TextStyle } from "react-native";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { Menu } from "../../../components/ui/Menu";
import { ResourceOpenButton } from "../../apps/ResourceOpenButton";
import { tryCopyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { useEnvironmentServerConfig, useQuietThreadShell } from "../../../state/entities";
import { previewEnvironment } from "../../../state/preview";
import {
  useEnvironmentScope,
  useEnvironmentScopeDenied,
  usePreparedConnection,
} from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useOpenLocalPreview } from "../../browser/useOpenLocalPreview";
import { InspectorSheetContext } from "../../layout/workspace-inspector-sheet";
import { ThreadInspectorNavigationContext } from "../thread-inspector-navigation";
import {
  artifactPreviewSessionKey,
  openArtifactOnMobile,
  resolveArtifactOpenStrategy,
} from "../../apps/artifacts/artifactOpenMode.logic";
// bottega: Open previously verified cards immediately.
import { presentResolvedCard, recentCards } from "../../apps/artifacts/recentArtifactSessions";
import { prewarmPreviewTunnel } from "../../apps/artifacts/previewTunnelBridge";

type Selection = NonNullable<
  Extract<ArtifactFeedbackPresentation["entries"][number], { kind: "note" }>["selection"]
>;

const styles = StyleSheet.create({
  feedbackControl: { minWidth: 44, minHeight: 44 },
});

const ARTIFACT_TYPE_SYMBOLS = {
  design: "rectangle.3.group",
  slides: "display",
  docs: "doc.text",
  whiteboard: "paintbrush.pointed",
  sheets: "tablecells",
  data: "chart.bar.xaxis",
  "design-system": "paintpalette",
  motion: "video",
} as const satisfies Record<OpenArtifactTypeId, AppSymbolName>;

export function ArtifactPreviewLink(props: {
  readonly environmentId: EnvironmentId;
  readonly source: ArtifactFeedbackPresentation["sourceCard"];
  readonly title: string;
  readonly artifactType?: OpenArtifactTypeId | undefined;
  readonly inMessage?: boolean;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const openLocalPreview = useOpenLocalPreview();
  const inInspector = use(ThreadInspectorNavigationContext) !== null;
  const closeInspectorSheet = use(InspectorSheetContext);
  const open = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const resolveArtifact = useAtomCommand(previewEnvironment.resolveArtifact, {
    reportFailure: false,
  });
  const scope = props.source ? scopeThreadRef(props.environmentId, props.source.threadId) : null;
  const sourceThread = useQuietThreadShell(scope);
  const environmentId = scope?.environmentId ?? null;
  const serverConfig = useEnvironmentServerConfig(environmentId);
  const prepared = usePreparedConnection(environmentId);
  const canOpen = useEnvironmentScope(environmentId, AuthPreviewOperateScope);
  const hasTerminalOperateScope = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const accessDenied = useEnvironmentScopeDenied(
    props.inMessage ? environmentId : null,
    AuthPreviewOperateScope,
  );
  const opening = useRef(false);
  const icon: AppSymbolName = props.artifactType
    ? ARTIFACT_TYPE_SYMBOLS[props.artifactType]
    : props.inMessage
      ? "rectangle.3.group"
      : "cube";
  const label = gt`Open artifact ${{ title: props.title }}`;

  const openSource = async (source: NonNullable<ArtifactFeedbackPresentation["sourceCard"]>) => {
    if (opening.current) return;
    opening.current = true;
    const threadId =
      (sourceThread?.lineage.sideChat ? sourceThread.lineage.parentThreadId : null) ??
      source.threadId;
    const strategy = resolveArtifactOpenStrategy({
      serverConfig,
      hasTerminalOperateScope,
      hasTicketedAuth: Option.isNone(prepared) || prepared.value.httpAuthorization !== null,
    });
    if (strategy !== "streamed-browser") {
      prewarmPreviewTunnel(props.environmentId);
    }
    const presentRoute = (present: () => void) =>
      closeInspectorSheet ? closeInspectorSheet(present) : present();
    const opened = await openArtifactOnMobile({
      environmentId: props.environmentId,
      panelThreadId: threadId,
      source,
      inInspector,
      strategy,
      // bottega: Resolve the host in parallel with a live local page.
      recentCards,
      resolveArtifact,
      openPreview: open,
      openLocalPreview,
      // bottega: Reuse the retained editor after dismissing the inspector sheet.
      openLocalPreviewFullScreen: (params) =>
        presentRoute(() => {
          const sessionKey = artifactPreviewSessionKey(params.environmentId, params.artifact);
          if (presentResolvedCard(params.environmentId, params.artifact, params.url)) return;
          navigation.navigate("ThreadLocalPreview", { ...params, sessionKey });
        }),
      openBrowserPreview: (params) =>
        presentRoute(() => navigation.navigate("ThreadBrowserPreview", params)),
      onBeforeNavigate: () => Keyboard.dismiss(),
    }).catch(() => false);
    opening.current = false;
    if (!opened) {
      Dialog.alert(
        gt`Could not open the artifact`,
        gt`The artifact may have been deleted or you may no longer have access.`,
      );
    }
  };

  if (!props.inMessage) {
    const source = props.source;
    return (
      <ResourceOpenButton
        title={props.title}
        icon={icon}
        label={label}
        onPress={source && canOpen ? () => void openSource(source) : undefined}
      />
    );
  }

  const content = (
    <>
      <SymbolView
        name={icon}
        size={14}
        accessible={false}
        tintColorClassName="accent-user-bubble-foreground-muted"
        type="monochrome"
      />
      <Text className="min-w-0 shrink font-t3-medium text-xs text-user-bubble-foreground-muted">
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
            {gt`You need preview access to open this artifact.`}
          </Text>
        ) : null}
      </View>
    );
  }
  const source = props.source;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      className="max-w-full flex-row items-center gap-1.5 active:opacity-70"
      style={styles.feedbackControl}
      onPress={() => void openSource(source)}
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
      actions={[{ id: "copy", title: gt`Copy message`, image: "doc.on.doc" }]}
      onPressAction={async ({ nativeEvent }) => {
        if (nativeEvent.event === "copy" && !(await tryCopyTextWithHaptic(props.copyText))) {
          Dialog.alert(gt`Could not copy`, gt`Try again.`);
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
        <FeedbackDisclosure label={gt`View original legacy message`}>
          <Text selectable className="text-xs text-user-bubble-foreground-muted">
            {feedback.legacyText}
          </Text>
        </FeedbackDisclosure>
      ) : null}
    </View>
  );
}
