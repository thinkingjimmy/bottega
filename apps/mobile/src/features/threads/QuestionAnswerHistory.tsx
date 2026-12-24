/**
 * [INPUT]: Original questions, saved answers, and environment-scoped attachment URLs.
 * [OUTPUT]: The expanded question text, read-only choices, and submitted attachments.
 * [POS]: The question disclosure body in the native thread feed.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import type {
  UserInputAttachmentAnswerPayload,
  UserInputAttachments,
} from "@t3tools/contracts/providerPolicy";
import { Image } from "expo-image";
import { useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { getBottegaQuestionAnswerHistory } from "@t3tools/client-runtime/work-log/user-input";
import { AppText as Text } from "../../components/ui/AppText";
import { assetImageSource } from "../../lib/assetImageSource";
import { cn } from "../../lib/cn";
import { useAssetUrl } from "../../state/assets";

function AnswerFile(props: {
  environmentId: EnvironmentId;
  attachment: UserInputAttachments[string][number];
}) {
  const resource = { _tag: "attachment", attachmentId: props.attachment.id } as const;
  const url = useAssetUrl(props.environmentId, resource);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={props.attachment.name}
      disabled={!url}
      onPress={() => {
        if (url) void tryOpenExternalUrl(url);
      }}
      className="gap-1"
    >
      {props.attachment.type === "image" && url ? (
        <Image
          source={assetImageSource(props.environmentId, resource, url)}
          cachePolicy="memory-disk"
          style={{ width: 160, height: 96 }}
          contentFit="contain"
        />
      ) : null}
      <Text className="text-sm text-foreground underline">{props.attachment.name}</Text>
    </Pressable>
  );
}

export function QuestionAnswerHistory(props: {
  environmentId: EnvironmentId;
  answer: UserInputAttachmentAnswerPayload;
  questions?: ReadonlyArray<OrchestrationV2UserInputQuestion> | undefined;
}) {
  // bottega: Use the same saved choice and free-text presentation as the web timeline.
  const history = getBottegaQuestionAnswerHistory(props.answer, props.questions, useMessages());
  return (
    <View className="gap-3">
      {history.map((entry) => (
        <View key={entry.id} className="gap-1.5">
          {entry.question ? (
            <Text className="text-sm text-foreground-muted">{entry.question}</Text>
          ) : null}
          {entry.options.length > 0 ? (
            <View className="ms-3 gap-1.5">
              {entry.options.map((option) => (
                <View key={option.value} className="flex-row items-start gap-2">
                  <View
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      option.selected ? "bg-foreground" : "border border-foreground-muted",
                    )}
                  />
                  <View className="min-w-0 flex-1">
                    <Text
                      accessibilityState={{ selected: option.selected }}
                      className={cn(
                        "text-sm",
                        option.selected
                          ? "font-t3-medium text-foreground"
                          : "text-foreground-muted",
                      )}
                    >
                      {option.label}
                    </Text>
                    {option.description ? (
                      <Text className="text-xs text-foreground-muted">{option.description}</Text>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          ) : null}
          {entry.writtenAnswer ? (
            <Text className="ms-3 text-sm text-foreground">{entry.writtenAnswer}</Text>
          ) : null}
          {entry.attachments.map((attachment) => (
            <AnswerFile
              key={attachment.id}
              environmentId={props.environmentId}
              attachment={attachment}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
