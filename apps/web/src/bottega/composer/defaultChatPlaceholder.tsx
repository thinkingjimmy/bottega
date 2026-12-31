/**
 * [INPUT]: Localized composer instructions and whether a conversation has started.
 * [OUTPUT]: A full accessible label and a visual hint sized to the current conversation card.
 * [POS]: Default prompt in the web and desktop chat composer.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";

function ChatHint({ label, started }: { label: string; started: boolean }) {
  const gt = useGT();
  const ask = gt`Ask anything...`;
  return (
    <>
      <span className="@max-[33.75rem]/chat-card:hidden">{label}</span>
      <span className="hidden truncate @max-[33.75rem]/chat-card:block @max-[22.5rem]/chat-card:hidden">
        {ask}
      </span>
      <span className="hidden truncate @max-[22.5rem]/chat-card:block">
        {started ? gt`Reply…` : ask}
      </span>
    </>
  );
}

export function defaultChatPlaceholder(label: string, started: boolean) {
  return { label, content: <ChatHint label={label} started={started} /> };
}
