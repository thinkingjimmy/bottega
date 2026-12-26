import {
  environmentWriteFailure,
  type MatrixEnvironment,
  writeToEnvironments,
} from "@t3tools/client-runtime/environment-matrix";
import { type ChoiceTarget, scopedChoice } from "@t3tools/client-runtime/scoped-choice";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import { msg, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Platform } from "react-native";
import { useResolveClassNames } from "uniwind";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { Menu } from "../../../components/ui/Menu";
// bottega: Match Bottega's Settings menu rows with Android ripple feedback and grouped card surface.
import { RowPressable } from "../../../components/ui/RowPressable";
import { useReasonAlert } from "./ProblemRow";

/** One value picked for every environment in scope, "Mixed" while they differ. */
export function ScopedSettingChoice<
  Environment extends MatrixEnvironment,
  Value extends string | number,
>(props: {
  readonly label: string;
  readonly targets: ReadonlyArray<ChoiceTarget<Environment, Value>>;
  readonly options: ReadonlyArray<Value>;
  readonly text: (value: Value) => string;
  readonly write: (
    environment: Environment,
    value: Value,
  ) => Promise<AtomCommandResult<unknown, unknown>>;
}) {
  const gt = useGT();
  const m = useMessages();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const showReason = useReasonAlert();
  const [pending, setPending] = useState<{ readonly value: Value; readonly busy: boolean } | null>(
    null,
  );
  const state = scopedChoice(props.targets, m);
  // Keeps showing what was picked until every environment reports it back.
  if (pending !== null && !pending.busy && state.writes(pending.value).length === 0) {
    setPending(null);
  }
  const save = async (environments: ReadonlyArray<Environment>, value: Value) => {
    setPending({ value, busy: true });
    const outcome = await writeToEnvironments(environments, (environment) =>
      props.write(environment, value),
    );
    const failure = environmentWriteFailure(outcome, m);
    setPending(failure === null ? { value, busy: false } : null);
    if (failure === null) return;
    showReason(
      failure.title,
      failure.message,
      () =>
        void save(
          outcome.failed.map(({ environment }) => environment),
          value,
        ),
    );
  };
  const shown = pending?.value ?? state.value;
  const text =
    shown === null ? m(msg({ context: "values differ across targets" })`Mixed`) : props.text(shown);
  // Under the title: beside it, a label and its value don't both fit on a small phone.
  const line =
    pending?.busy === true ? m(msg("Saving…")) : [text, state.note].filter(Boolean).join(" · ");
  const disabled = state.disabled || pending?.busy === true;
  const pick = (id: string) => {
    const value = props.options.find((option) => String(option) === id);
    if (value === undefined) return;
    const environments = state.writes(value);
    if (environments.length > 0) void save(environments, value);
  };
  const row = (
    <ListRowLayout
      label={props.label}
      description={line}
      oneLine
      disabled={disabled}
      accessory={
        // bottega: Use Bottega's up/down chevron picker indicator to match Settings menu rows.
        <SymbolView
          name="chevron.up.chevron.down"
          size={15}
          tintColorClassName="accent-chevron"
          type="monochrome"
          weight="semibold"
        />
      }
    />
  );
  return disabled ? (
    row
  ) : (
    <Menu
      title={props.label}
      actions={props.options.map((option) => ({
        id: String(option),
        title: props.text(option),
        state: option === shown ? ("on" as const) : ("off" as const),
      }))}
      onPressAction={({ nativeEvent }) => pick(nativeEvent.event)}
    >
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={gt`${{ label: props.label }}, ${{ value: line }}`}
        onPress={() => undefined}
        android_ripple={{ color: rippleStyle.backgroundColor }}
        unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
        className="bg-grouped-card"
      >
        {row}
      </RowPressable>
    </Menu>
  );
}
