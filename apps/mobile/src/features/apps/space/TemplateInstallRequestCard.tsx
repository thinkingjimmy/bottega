/**
 * [INPUT]: A `template_install_request` Orchestration V2 projected turn item, environment ID, and muted timeline icon color.
 * [OUTPUT]: Mobile in-chat approval card (1:1 aligned with `SecretRequestCard`) for pending requests and compact single-row timeline records once resolved.
 * [POS]: Rendered by `ThreadFeed.tsx` next to `SecretRequestCard` for agent-requested official Open Artifact template installs.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  templateInstallRequestAnswerInput,
  templateInstallRequestFailureMessage,
  type TemplateInstallRequestItem,
} from "@t3tools/client-runtime/template-install-request";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactTemplateInstallDecision } from "@t3tools/contracts/bottega";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { textDirection, withTextDirectionMark } from "@t3tools/shared/textDirection";
import { useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Pressable, View, type ColorValue } from "react-native";

import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { useEnvironmentScope } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import { mobileApps } from "../mobileApps";
import { useSpaceLabels } from "./SpaceLabels";
import {
  formatTemplateInstallSafetyDetails,
  resolveTemplateInstallRequestPresentation,
} from "./templateInstallRequestCard.logic";

const PACKAGE_SYMBOL: AppSymbolName = "cube";
const SHIELD_SYMBOL: AppSymbolName = "checkmark.shield";

export function TemplateInstallRequestCard(props: {
  readonly environmentId: EnvironmentId;
  readonly projectedItem: OrchestrationV2ProjectedTurnItem;
  readonly iconColor: ColorValue;
}) {
  const m = useMessages();
  const { item, visibility } = props.projectedItem;
  if (item.type !== "template_install_request") return null;

  const presentation = resolveTemplateInstallRequestPresentation(item, visibility, m);
  if (presentation.kind === "pending") {
    return (
      <PendingTemplateInstallRequestCard
        environmentId={props.environmentId}
        item={item}
        iconColor={props.iconColor}
      />
    );
  }

  return (
    <View
      testID={`template-install-request-${presentation.outcome}`}
      className="mb-3 min-h-9 flex-row items-center gap-2 px-1"
    >
      <SymbolView
        name={presentation.icon}
        size={13}
        tintColor={props.iconColor}
        type="monochrome"
      />
      <Text className="flex-1 font-sans text-sm text-foreground-muted" numberOfLines={2}>
        {presentation.text}
      </Text>
    </View>
  );
}

function PendingTemplateInstallRequestCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: TemplateInstallRequestItem;
  readonly iconColor: ColorValue;
}) {
  const gt = useGT();
  const m = useMessages();
  const { kindLabel } = useSpaceLabels();
  const { item } = props;
  const canOperate = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const answer = useAtomCommand(mobileApps.answerOpenArtifactTemplateInstallRequest, {
    label: "answer template install request",
    reportFailure: false,
    reportDefect: false,
  });

  const [busy, setBusy] = useState<OpenArtifactTemplateInstallDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const send = async (decision: OpenArtifactTemplateInstallDecision) => {
    if (inFlight.current || !canOperate) return;
    inFlight.current = true;
    setBusy(decision);
    setError(null);
    const result = await answer({
      environmentId: props.environmentId,
      input: templateInstallRequestAnswerInput(item, decision),
    }).finally(() => {
      inFlight.current = false;
      setBusy(null);
    });
    if (result._tag === "Success") return;
    if (!isAtomCommandInterrupted(result)) {
      setError(templateInstallRequestFailureMessage(squashAtomCommandFailure(result), m));
    }
  };

  const title = gt`Install official template · ${{ name: item.name }}`;
  const reason = item.reason.trim();

  return (
    <View
      testID="template-install-request-pending"
      className="mb-3 gap-3 rounded-[20px] border border-border bg-card-alt p-4"
    >
      <View className="gap-1.5">
        <View className="flex-row items-center gap-2">
          <SymbolView
            name={PACKAGE_SYMBOL}
            size={18}
            tintColorClassName="accent-warning-foreground"
            type="monochrome"
          />
          <Text
            className="min-w-0 flex-1 font-t3-bold text-base text-foreground"
            numberOfLines={2}
            style={{ writingDirection: textDirection(title) }}
          >
            {withTextDirectionMark(title)}
          </Text>
        </View>
        {reason.length > 0 ? (
          <Text
            className="font-sans text-sm leading-5 text-foreground-muted"
            selectable
            style={{ writingDirection: textDirection(reason) }}
          >
            {withTextDirectionMark(reason)}
          </Text>
        ) : null}
      </View>

      {error !== null ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          className="font-sans text-sm text-danger-foreground"
        >
          {error}
        </Text>
      ) : !canOperate ? (
        <Text className="font-sans text-xs text-foreground-muted">
          {gt`Only someone who can run agents on this computer can install templates or decline.`}
        </Text>
      ) : null}

      <Button
        label={gt`Install & continue`}
        tone="primary"
        fullWidth
        loading={busy === "install"}
        disabled={busy !== null || !canOperate}
        onPress={() => void send("install")}
      />

      <View className="flex-row items-center justify-between gap-2">
        <Pressable
          testID="template-install-request-safety-button"
          accessibilityRole="button"
          className="min-h-11 flex-1 flex-row items-center gap-1.5"
          onPress={() =>
            Dialog.alert(
              withTextDirectionMark(item.name),
              formatTemplateInstallSafetyDetails({
                item,
                baseEditorLabel: kindLabel(item.base),
                resolve: m,
              }),
            )
          }
        >
          <SymbolView
            name={SHIELD_SYMBOL}
            size={13}
            tintColor={props.iconColor}
            type="monochrome"
          />
          <Text className="flex-1 font-sans text-xs text-foreground-muted" numberOfLines={1}>
            {gt`Pure template · Security scan passed`}
          </Text>
        </Pressable>
        <Button
          label={gt({ context: "verb, declines installing an official template" })`Not now`}
          tone="text"
          loading={busy === "decline"}
          disabled={busy !== null || !canOperate}
          onPress={() => void send("decline")}
        />
      </View>
    </View>
  );
}
