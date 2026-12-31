// bottega: Gate new managed ChatGPT account registration in the account picker.
import { resolveChatGptAccountPickerPolicy } from "@t3tools/client-runtime/bottega/codex-managed-visibility";
import {
  CHATGPT_ACCOUNT_HINT,
  OTHER_CHATGPT_ACCOUNT_METHOD,
} from "@t3tools/client-runtime/chatgpt-accounts";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";
import type { ProviderAuthMethod } from "@t3tools/contracts/providerSetup";
import { RadioGroup, Radio } from "../ui/radio-group";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { ChatGptConnectionButton } from "./ChatGptConnectionButton";

export function ChatGptAccountPicker({
  open,
  methods,
  onClose,
  onSelect,
  onRemove,
  disabled,
  canRemove,
  error,
  signedIn,
  removing,
}: {
  open: boolean;
  methods: readonly ProviderAuthMethod[];
  onClose: () => void;
  onSelect: (methodId: string) => void;
  onRemove: (methodId: string) => void;
  disabled: boolean;
  canRemove: boolean;
  error: string | null;
  /** Another account replaces the current one, instead of signing in again. */
  signedIn: boolean;
  removing: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  // bottega: Hide Use a different account and Continue with ChatGPT when codex-chatgpt-managed is hidden.
  const pickerPolicy = resolveChatGptAccountPickerPolicy(methods);
  const { profiles } = pickerPolicy;
  const [selection, setSelection] = useState<string | null>(null);
  const selectedMethodId = pickerPolicy.selectMethodId(selection);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{signedIn ? gt`Switch ChatGPT account` : gt`Reconnect ChatGPT`}</DialogTitle>
          <DialogDescription>{m(CHATGPT_ACCOUNT_HINT)}</DialogDescription>
        </DialogHeader>
        <div className="px-6 pb-6">
          <RadioGroup
            aria-label={gt`ChatGPT account to connect`}
            disabled={disabled}
            value={selectedMethodId}
            onValueChange={(value) => setSelection(value)}
          >
            {profiles.map((profile) => (
              <label
                key={profile.id}
                className="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 text-sm"
              >
                <Radio value={profile.id} />
                <span className="min-w-0 break-all font-medium">{profile.name}</span>
              </label>
            ))}
            {/* bottega: Hide Use a different account when codex-chatgpt-managed is hidden. */}
            {pickerPolicy.allowDifferentAccount ? (
              <label className="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 text-sm">
                <Radio value={OTHER_CHATGPT_ACCOUNT_METHOD} />
                <span className="font-medium">
                  <T>Use a different account</T>
                </span>
              </label>
            ) : null}
          </RadioGroup>
        </div>
        {error ? (
          <p role="alert" className="px-6 pb-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          {/* bottega: Guard removal control when no saved profile is selected while managed registrations are hidden. */}
          {profiles.find((profile) => profile.id === selectedMethodId)?.canRemove &&
          selectedMethodId !== null ? (
            <Button
              variant="ghost"
              disabled={disabled || !canRemove}
              onClick={() => onRemove(selectedMethodId)}
            >
              {removing ? <Spinner aria-hidden /> : null}
              <T>Remove connection</T>
            </Button>
          ) : null}
          {/* bottega: Keep saved-profile selection non-null and avoid Continue with ChatGPT copy while hidden. */}
          <ChatGptConnectionButton
            disabled={disabled || selectedMethodId === null}
            onClick={() => {
              if (selectedMethodId !== null) onSelect(selectedMethodId);
            }}
          >
            {pickerPolicy.useManagedActionLabel
              ? signedIn
                ? gt`Switch account`
                : gt`Reconnect account`
              : undefined}
          </ChatGptConnectionButton>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
