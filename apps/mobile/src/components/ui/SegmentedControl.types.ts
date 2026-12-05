export interface SegmentedControlProps<Value extends number | string> {
  readonly options: readonly {
    readonly value: Value;
    readonly label: string;
    readonly accessibilityLabel?: string;
  }[];
  readonly selected: Value;
  readonly onSelect: (value: Value) => void;
  // bottega: A sheet-level picker can use a full 44-point target and UIKit's own selection colors.
  readonly size?: "default" | "compact" | "large";
  readonly variant?: "standalone" | "card" | "system";
  readonly role?: "tab" | "button";
  readonly className?: string;
}
