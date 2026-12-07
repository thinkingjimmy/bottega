/**
 * [INPUT]: Available browser microphone IDs and a selection handler.
 * [OUTPUT]: A single-device select with System default and a label for unavailable selections.
 * [POS]: Shared between voice Settings, microphone testing, and voice setup.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import { CheckIcon } from "lucide-react";

import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import type { BrowserMicrophone } from "~/speech/browserMicrophones";

const SYSTEM_DEFAULT = "default";

export function MicrophonePicker({
  devices,
  value,
  savedLabel,
  onChange,
  label,
  id,
  className,
  disabled,
}: {
  devices: readonly BrowserMicrophone[];
  value: string | null;
  savedLabel?: string | undefined;
  onChange: (deviceId: string) => void;
  label: string;
  id?: string;
  className?: string;
  disabled?: boolean;
}) {
  const gt = useGT();
  const selected = devices.find(({ deviceId }) => deviceId === value);
  const selection = value === "" ? SYSTEM_DEFAULT : value;
  const systemDefault = gt`System default`;
  const unavailable =
    savedLabel !== undefined
      ? savedLabel || gt`Saved microphone`
      : gt`Selected microphone (Unavailable)`;
  const displayName =
    value === null ? label : value ? (selected?.label ?? unavailable) : systemDefault;

  return (
    <Select
      value={selection}
      disabled={disabled}
      onValueChange={(next, details) => {
        // A device refresh can make the select propose its initial value while items register.
        if (details.reason !== "item-press" || next === null) {
          details.cancel();
          return;
        }
        onChange(next === SYSTEM_DEFAULT ? "" : next);
      }}
    >
      <SelectTrigger id={id} className={className} size="sm" aria-label={label}>
        <SelectValue>{displayName}</SelectValue>
      </SelectTrigger>
      <SelectPopup
        align="end"
        alignItemWithTrigger={false}
        className="max-w-[min(20rem,calc(100vw-2rem))]"
      >
        <SelectItem value={SYSTEM_DEFAULT}>
          <span className="flex items-center justify-between gap-3">
            {systemDefault}
            {selection === SYSTEM_DEFAULT ? <CheckIcon aria-hidden /> : null}
          </span>
        </SelectItem>
        {value && !selected ? (
          <SelectItem value={value} disabled={savedLabel === undefined}>
            {unavailable}
          </SelectItem>
        ) : null}
        {devices.map((device) => (
          <SelectItem key={device.deviceId} value={device.deviceId}>
            <span className="flex items-center justify-between gap-3 wrap-anywhere">
              {device.label}
              {selection === device.deviceId ? <CheckIcon aria-hidden /> : null}
            </span>
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
