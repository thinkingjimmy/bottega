/**
 * [INPUT]: Environment settings, usage model IDs, and settings write permissions.
 * [OUTPUT]: The inline model price editor and a command to edit a model from the usage report.
 * [POS]: Automatically saves row edits and resets at the bottom of Settings → Usage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { AuthSettingsWriteScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ChevronDownIcon, PlusIcon, RotateCcwIcon, XIcon } from "lucide-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { msg, T, useGT, useLocale, useMessages, Var, plural, part } from "gt-react";
import { type Ref, useImperativeHandle, useRef, useState } from "react";

import { USAGE_MODEL_PRICES_ID } from "~/bottega/usage/settings";
import { cn } from "../../lib/utils";
import { environmentAvailabilityByIdAtom } from "../../bottega/sidebar/environmentAvailabilityAtom";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { environmentSession, readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import type { EnvironmentUsageStatus } from "@t3tools/client-runtime/state/usage-selection";
import { scrollToSettingsTarget, useSettingsSearchTarget } from "../settings/settingsLayout";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Menu, MenuCheckboxItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { isUsagePriceEdit, USAGE_PRICE_FIELDS } from "./usagePriceForm";
import {
  isEmptyUsagePriceDraft,
  usageAliasCell,
  usagePriceCell,
  usagePriceIssueMessage,
  usagePriceTableChanges,
  usagePriceTableErrors,
  type UsagePriceDraft,
  type UsagePriceField,
} from "./usagePriceTable";
import {
  writeUsagePrices,
  type UsagePriceTarget,
  type UsagePriceWriteResult,
} from "./usagePriceTargets";

const priceTargetsAtom = Atom.make((get): readonly UsagePriceTarget[] =>
  [...get(environmentPresentations.presentationsAtom)].map(([environmentId, environment]) => {
    const settings = get(serverEnvironment.settingsValueAtom(environmentId));
    const session = get(environmentSession.sessionStateAtom(environmentId));
    const sessionData = AsyncResult.getOrElse(session, () => null);
    const access =
      session._tag === "Failure"
        ? "denied"
        : sessionData === null
          ? session.waiting
            ? "pending"
            : "denied"
          : sessionGrantsScope(sessionData, AuthSettingsWriteScope)
            ? "granted"
            : "denied";
    return {
      environmentId,
      label: environment.entry.target.label,
      prices: settings?.usagePriceOverrides ?? null,
      aliases:
        environment.serverConfig?.environment.capabilities.usageModelAliases === true
          ? (settings?.usageModelAliases ?? null)
          : null,
      unavailable:
        environment.connection.phase !== "connected"
          ? // bottega: A computer whose remote control is off is not offline.
            get(environmentAvailabilityByIdAtom).get(environmentId) === "remoteControlOff"
            ? msg("Remote control off")
            : msg("Offline")
          : settings === null
            ? msg("Prices not loaded")
            : access === "pending"
              ? msg("Checking permissions…")
              : access === "denied"
                ? msg("Read-only access")
                : null,
    };
  }),
);

const hasCustomRow = (targets: readonly UsagePriceTarget[], model: string) =>
  targets.some(
    (target) =>
      Object.hasOwn(target.prices ?? {}, model) || Object.hasOwn(target.aliases ?? {}, model),
  );

// A new row holding only a model ID (as Set price opens it) is not yet tied to a destination.
const isModelOnlyDraft = (draft: UsagePriceDraft) =>
  draft.isNew &&
  (draft.alias ?? "").trim() === "" &&
  Object.values(draft.values).every((value) => value.trim() === "");

type SaveAttempt = {
  readonly draft: UsagePriceDraft;
  readonly destinations: readonly {
    readonly environmentId: EnvironmentId;
    readonly label: string;
  }[];
  readonly results: ReadonlyMap<
    EnvironmentId,
    UsagePriceWriteResult | { readonly status: "saving" }
  >;
};

export interface UsagePriceEditor {
  editModel(model: string, environmentIds: ReadonlySet<EnvironmentId> | null): void;
}

function focusPriceRow(row: HTMLTableRowElement) {
  (row.querySelector<HTMLInputElement>("input:enabled") ?? row).focus();
}

// bottega: Save inline price edits when the user finishes editing a row.
export function UsagePriceOverrides({
  usage,
  ref,
}: {
  readonly usage: readonly EnvironmentUsageStatus[];
  readonly ref?: Ref<UsagePriceEditor>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useLocale();
  const sectionRef = useSettingsSearchTarget<HTMLElement>(USAGE_MODEL_PRICES_ID);
  const tableRef = useRef<HTMLTableElement>(null);
  const discardRef = useRef<HTMLButtonElement>(null);
  const environments = useAtomValue(priceTargetsAtom).map((target) =>
    target.unavailable === null ? target : { ...target, unavailable: messages(target.unavailable) },
  );
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<EnvironmentId> | null>(null);
  const selected = environments.filter(
    (environment) => selectedIds === null || selectedIds.has(environment.environmentId),
  );
  const [drafts, setDrafts] = useState<readonly UsagePriceDraft[]>([]);
  const [pending, setPending] = useState(false);
  const savingRef = useRef(false);
  const [attempt, setAttempt] = useState<SaveAttempt | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const focusRowRef = useRef<string | null>(null);
  const nextRowId = useRef(0);
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const customModels = [
    ...new Set(
      selected.flatMap((environment) => [
        ...Object.keys(environment.prices ?? {}),
        ...Object.keys(environment.aliases ?? {}),
      ]),
    ),
  ].sort();
  const models = [
    ...new Set([
      ...customModels,
      ...usage
        .filter((environment) =>
          selected.some((target) => target.environmentId === environment.environmentId),
        )
        .flatMap((environment) => environment.summary?.buckets.map((bucket) => bucket.model) ?? []),
    ]),
  ].sort();
  const rows: readonly UsagePriceDraft[] = [
    ...customModels
      .filter(
        (model) =>
          !attempt?.draft.isNew ||
          attempt.draft.model.trim() !== model ||
          !drafts.some((draft) => draft.id === attempt.draft.id),
      )
      .map(
        (model) =>
          drafts.find((draft) => draft.id === `model:${model}`) ?? {
            id: `model:${model}`,
            model,
            isNew: false,
            values: {},
          },
      ),
    ...drafts.filter((draft) => draft.isNew),
  ];
  const stagedDrafts = drafts.filter((draft) => !isEmptyUsagePriceDraft(draft));
  const errors = new Map(
    stagedDrafts.flatMap((draft) => [
      ...usagePriceTableErrors(selected, [draft], locale, messages),
    ]),
  );
  // A prefilled model ID is ready for editing before the user chooses a price or mapping.
  const awaitingPrice = new Set<string>();
  for (const draft of stagedDrafts) {
    if (!draft.isNew) continue;
    if (draft.model.trim() === "")
      errors.set(draft.id, { message: gt`Enter a model ID.`, incomplete: false });
    else if (
      attempt?.draft.id !== draft.id &&
      (customModels.includes(draft.model.trim()) ||
        drafts.some((other) => other.id !== draft.id && other.model.trim() === draft.model.trim()))
    )
      errors.set(draft.id, {
        message: gt`This model already has a row. Edit its prices there.`,
        incomplete: false,
      });
    else if (isModelOnlyDraft(draft)) awaitingPrice.add(draft.id);
  }
  const failedDestinations =
    attempt?.destinations.filter(
      (destination) => attempt.results.get(destination.environmentId)?.status === "failed",
    ) ?? [];
  const hasFailedSaves = failedDestinations.length > 0;
  const locked = pending || hasFailedSaves;
  const hasChanges = stagedDrafts.length > 0;
  const destinationLocked = stagedDrafts.some((draft) => !isModelOnlyDraft(draft));
  const destinationLabel =
    selected.length === 1
      ? selected[0]!.label
      : gt`${plural({ count: selected.length }, { one: part`${{ count: selected.length }} environments`, other: part`${{ count: selected.length }} environments` })}`;
  const selectionLabel = selectedIds === null ? gt`All environments` : destinationLabel;
  const discard = () => {
    setDrafts([]);
    setAttempt(null);
  };
  const selectEnvironments = (ids: ReadonlySet<EnvironmentId> | null) => {
    const next = environments.filter((target) => ids === null || ids.has(target.environmentId));
    setSelectedIds(ids);
    setDrafts((previous) =>
      previous.filter(
        (draft) => !isModelOnlyDraft(draft) || !hasCustomRow(next, draft.model.trim()),
      ),
    );
    setAttempt(null);
  };
  const updateDraft = (draft: UsagePriceDraft) => {
    setDrafts((previous) =>
      previous.some((entry) => entry.id === draft.id)
        ? previous.map((entry) => (entry.id === draft.id ? draft : entry))
        : [...previous, draft],
    );
    if (!savingRef.current) setAttempt(null);
  };
  const addModel = (model = "") => {
    const id = `new:${nextRowId.current++}`;
    focusRowRef.current = id;
    updateDraft({ id, model, isNew: true, values: {} });
  };
  useImperativeHandle(ref, () => ({
    editModel(model, environmentIds) {
      const nextIds = hasChanges ? selectedIds : environmentIds;
      const targets = environments.filter(
        (environment) => nextIds === null || nextIds.has(environment.environmentId),
      );
      if (locked || targets.length === 0) {
        scrollToSettingsTarget(USAGE_MODEL_PRICES_ID, { highlight: false });
        return;
      }

      if (nextIds !== selectedIds) selectEnvironments(nextIds);
      const existing = targets.some(
        (target) =>
          Object.hasOwn(target.prices ?? {}, model) || Object.hasOwn(target.aliases ?? {}, model),
      );
      const draft = drafts.find((entry) => entry.isNew && entry.model.trim() === model);
      if (!existing && !draft) {
        addModel(model);
        return;
      }

      const id = draft?.id ?? `model:${model}`;
      const row =
        nextIds === selectedIds
          ? tableRef.current?.querySelector<HTMLTableRowElement>(
              `[data-row-id="${CSS.escape(id)}"]`,
            )
          : undefined;
      if (row) focusPriceRow(row);
      else focusRowRef.current = id;
    },
  }));
  const matchesSaved = (
    row: UsagePriceDraft,
    cell: { value: string; placeholder: string },
    value: string,
  ) =>
    !row.isNew &&
    cell.placeholder !== gt`Mixed` &&
    cell.placeholder !== gt`Unavailable` &&
    value === cell.value;
  const updateOrDropDraft = (draft: UsagePriceDraft) => {
    if (!draft.isNew && Object.keys(draft.values).length === 0 && draft.alias === undefined)
      setDrafts((previous) => previous.filter((entry) => entry.id !== draft.id));
    else updateDraft(draft);
  };
  const editCell = (row: UsagePriceDraft, field: UsagePriceField, value: string) => {
    const values = { ...row.values, [field]: value };
    const original = usagePriceCell(selected, row.model, field, messages);
    if (matchesSaved(row, original, value)) delete values[field];
    updateOrDropDraft({ ...row, values });
  };
  const editAlias = (row: UsagePriceDraft, value: string) => {
    const { alias: _alias, ...rest } = row;
    const original = usageAliasCell(selected, row.model, messages);
    updateOrDropDraft(
      matchesSaved(row, original, value)
        ? // A restored mapping hides the price inputs, so their typed values go too.
          { ...rest, values: value === "" ? rest.values : {} }
        : { ...rest, alias: value },
    );
  };
  const save = async (draft: UsagePriceDraft, retry = false) => {
    if (savingRef.current || (!retry && locked)) return;
    const destinations = retry ? failedDestinations : selected;
    if (destinations.length === 0) return;
    const targets = destinations.map(
      (destination) =>
        environments.find(
          (environment) => environment.environmentId === destination.environmentId,
        ) ?? {
          ...destination,
          prices: null,
          aliases: null,
          unavailable: gt`Environment removed`,
        },
    );
    const changes = new Map(
      targets.map((target) => [target.environmentId, usagePriceTableChanges(target, [draft])]),
    );
    savingRef.current = true;
    setPending(true);
    setAttempt((previous) => ({
      draft,
      destinations: retry && previous ? previous.destinations : targets,
      results: new Map([
        ...(retry && previous ? previous.results : []),
        ...targets.map((target) => [target.environmentId, { status: "saving" } as const] as const),
      ]),
    }));
    let failed = false;
    await writeUsagePrices({
      targets: targets.map((target) => {
        const [issue] = changes.get(target.environmentId)!.errors.values();
        return {
          ...target,
          unavailable:
            target.unavailable ??
            (issue ? usagePriceIssueMessage(issue, [target.label], locale, messages) : null),
        };
      }),
      changes: new Map([...changes].map(([id, plan]) => [id, plan.changes])),
      write: async (input) =>
        readEnvironmentScope(input.environmentId, AuthSettingsWriteScope)
          ? updateSettings(input)
          : { _tag: "Failure" },
      onResult: (environmentId, result) => {
        if (result.status === "failed") failed = true;
        setAttempt((previous) =>
          previous === null
            ? null
            : { ...previous, results: new Map(previous.results).set(environmentId, result) },
        );
      },
    });
    if (!failed) setDrafts((previous) => previous.filter((entry) => entry.id !== draft.id));
    savingRef.current = false;
    setPending(false);
  };
  const commitRow = (id: string) => {
    const draft = stagedDrafts.find((entry) => entry.id === id);
    if (draft && !errors.has(id) && !awaitingPrice.has(id)) void save(draft);
  };

  return (
    <section
      id={USAGE_MODEL_PRICES_ID}
      ref={sectionRef}
      tabIndex={-1}
      aria-labelledby="usage-model-prices-heading"
      className="flex min-w-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3" data-settings-scroll-target>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="usage-model-prices-heading" className="text-base font-semibold">
            <T>Custom model prices</T>
          </h2>
          <p className="text-xs text-muted-foreground">
            <T>
              Prices and mappings apply to all past and future usage on the environments you select.
              Changes save when you leave the row or press Enter.
            </T>
          </p>
        </div>
        {selected.length > 0 ? (
          <Button size="sm" variant="outline" disabled={hasFailedSaves} onClick={() => addModel()}>
            <PlusIcon aria-hidden />
            {gt`Add model price`}
          </Button>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Label id="usage-prices-apply-label" className="shrink-0">
              <T>Apply to</T>
            </Label>
            <Menu>
              <MenuTrigger
                render={<Button variant="outline" size="sm" className="min-w-0" />}
                aria-labelledby="usage-prices-apply-label usage-prices-selection"
                disabled={pending || destinationLocked}
              >
                <span id="usage-prices-selection" className="truncate">
                  {selectionLabel}
                </span>
                <ChevronDownIcon className="size-3.5 shrink-0" aria-hidden />
              </MenuTrigger>
              <MenuPopup align="start">
                <MenuCheckboxItem
                  checked={selectedIds === null}
                  closeOnClick={false}
                  onCheckedChange={(checked) => selectEnvironments(checked ? null : new Set())}
                >
                  <T>All environments</T>
                </MenuCheckboxItem>
                <MenuSeparator />
                {environments.map((environment) => (
                  <MenuCheckboxItem
                    key={environment.environmentId}
                    checked={selectedIds === null || selectedIds.has(environment.environmentId)}
                    closeOnClick={false}
                    onCheckedChange={(checked) => {
                      const next = new Set(selected.map((target) => target.environmentId));
                      if (checked) next.add(environment.environmentId);
                      else next.delete(environment.environmentId);
                      selectEnvironments(next.size === environments.length ? null : next);
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span dir="auto" className="min-w-0 flex-1 truncate">
                        {environment.label}
                      </span>
                      {environment.unavailable ? (
                        <span className="text-xs text-muted-foreground">
                          {environment.unavailable}
                        </span>
                      ) : null}
                    </span>
                  </MenuCheckboxItem>
                ))}
              </MenuPopup>
            </Menu>
          </div>
          <span className="text-xs text-muted-foreground">
            <T>USD / million tokens</T>
          </span>
        </div>
        {selected.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {environments.length === 0
              ? gt`Connect an environment to set model prices.`
              : gt`Select an environment to see and change its model prices.`}
          </p>
        ) : (
          <>
            <div className="min-w-0 overflow-hidden rounded-lg border border-border">
              <Table
                ref={tableRef}
                className="min-w-180 table-fixed"
                aria-label={gt`Custom model prices`}
              >
                <colgroup>
                  <col className="w-[22%]" />
                  <col className="w-[18%]" />
                  {USAGE_PRICE_FIELDS.map((field) => (
                    <col key={field.key} />
                  ))}
                  <col className="w-10" />
                </colgroup>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <T>Model ID</T>
                    </TableHead>
                    <TableHead>
                      <T>Map to</T>
                    </TableHead>
                    {USAGE_PRICE_FIELDS.map((field) => (
                      <TableHead key={field.key}>{messages(field.label)}</TableHead>
                    ))}
                    <TableHead aria-label={gt`Actions`} />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center whitespace-normal">
                        <p className="py-6 text-muted-foreground">
                          {selected.some((environment) => environment.prices === null)
                            ? gt`Some environment prices are unavailable.`
                            : gt`No custom prices or mappings. Add a row to set one.`}
                        </p>
                      </TableCell>
                    </TableRow>
                  ) : (
                    rows.map((row) => {
                      const aliasCell = usageAliasCell(selected, row.model, messages);
                      const alias = (row.alias ?? aliasCell.value).trim();
                      const rowError = errors.get(row.id);
                      // A missing price waits until focus leaves the row, so Input → Output is not flagged.
                      const error =
                        awaitingPrice.has(row.id) ||
                        (rowError?.incomplete && editingRowId === row.id)
                          ? undefined
                          : rowError?.message;
                      return (
                        <TableRow
                          key={row.id}
                          data-row-id={row.id}
                          tabIndex={-1}
                          onFocus={() => setEditingRowId(row.id)}
                          onBlur={(event) => {
                            if (!event.currentTarget.contains(event.relatedTarget)) {
                              setEditingRowId(null);
                              if (!discardRef.current?.contains(event.relatedTarget))
                                commitRow(row.id);
                            }
                          }}
                          onKeyDown={(event) => {
                            if (
                              event.key !== "Enter" ||
                              event.defaultPrevented ||
                              event.nativeEvent.isComposing ||
                              event.keyCode === 229 ||
                              !(event.target instanceof HTMLInputElement)
                            )
                              return;
                            event.preventDefault();
                            if (errors.get(row.id)?.incomplete) setEditingRowId(null);
                            commitRow(row.id);
                          }}
                          ref={(node) => {
                            if (node && !locked && focusRowRef.current === row.id) {
                              focusRowRef.current = null;
                              focusPriceRow(node);
                            }
                          }}
                        >
                          <TableCell className="whitespace-normal">
                            {row.isNew ? (
                              <Input
                                size="compact"
                                value={row.model}
                                aria-label={gt`New model ID`}
                                aria-invalid={error !== undefined || undefined}
                                list="usage-price-models"
                                placeholder={gt`Model ID`}
                                autoComplete="off"
                                spellCheck={false}
                                disabled={hasFailedSaves}
                                readOnly={pending}
                                onChange={(event) =>
                                  updateDraft({ ...row, model: event.target.value })
                                }
                              />
                            ) : (
                              <span
                                className={cn(
                                  "block break-all",
                                  row.removed && "text-muted-foreground line-through",
                                )}
                              >
                                {row.model}
                              </span>
                            )}
                            {error !== undefined ? (
                              <p role="alert" className="mt-1 text-xs text-destructive">
                                {error}
                              </p>
                            ) : null}
                          </TableCell>
                          {row.removed ? (
                            <TableCell colSpan={5}>
                              <span className="text-muted-foreground">
                                <T>Automatic pricing after saving</T>
                              </span>
                            </TableCell>
                          ) : (
                            <TableCell>
                              <Input
                                size="compact"
                                value={row.alias ?? aliasCell.value}
                                aria-label={gt`Map ${{ model: row.model || gt`new model` }} to model`}
                                list="usage-alias-models"
                                placeholder={row.isNew ? gt`Optional` : aliasCell.placeholder}
                                autoComplete="off"
                                spellCheck={false}
                                disabled={hasFailedSaves}
                                readOnly={pending}
                                onChange={(event) => editAlias(row, event.target.value)}
                              />
                            </TableCell>
                          )}
                          {row.removed ? null : alias !== "" ? (
                            <TableCell colSpan={4} className="whitespace-normal">
                              <span className="break-all text-muted-foreground">
                                <T>
                                  Counted as <Var>{alias}</Var>
                                </T>
                              </span>
                            </TableCell>
                          ) : (
                            USAGE_PRICE_FIELDS.map((field) => {
                              const cell = usagePriceCell(selected, row.model, field.key, messages);
                              const value = row.values[field.key] ?? (row.isNew ? "" : cell.value);
                              return (
                                <TableCell key={field.key}>
                                  <Input
                                    size="compact"
                                    inputMode="decimal"
                                    aria-label={gt`${{ field: messages(field.label) }} price for ${{ model: row.model || gt`new model` }}`}
                                    value={value}
                                    placeholder={
                                      row.isNew
                                        ? field.optional
                                          ? gt`Input rate`
                                          : "0.00"
                                        : cell.placeholder
                                    }
                                    autoComplete="off"
                                    disabled={hasFailedSaves}
                                    readOnly={pending}
                                    font="mono"
                                    onChange={(event) => {
                                      if (isUsagePriceEdit(value, event.target.value))
                                        editCell(row, field.key, event.target.value);
                                    }}
                                  />
                                </TableCell>
                              );
                            })
                          )}
                          <TableCell>
                            <Tooltip>
                              <TooltipTrigger
                                render={<Button size="icon-xs" variant="ghost" />}
                                disabled={locked}
                                aria-label={
                                  row.isNew
                                    ? gt`Remove new model`
                                    : gt`Reset price for ${{ model: row.model }} to automatic`
                                }
                                onClick={() => {
                                  if (row.isNew)
                                    setDrafts((previous) =>
                                      previous.filter((entry) => entry.id !== row.id),
                                    );
                                  else {
                                    const reset = { ...row, removed: true };
                                    updateDraft(reset);
                                    void save(reset);
                                  }
                                }}
                              >
                                {row.isNew ? <XIcon aria-hidden /> : <RotateCcwIcon aria-hidden />}
                              </TooltipTrigger>
                              <TooltipPopup>
                                {row.isNew ? gt`Remove row` : gt`Reset to automatic`}
                              </TooltipPopup>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            <datalist id="usage-price-models">
              {models
                .filter((model) => !customModels.includes(model))
                .map((model) => (
                  <option key={model} value={model} />
                ))}
            </datalist>
            <datalist id="usage-alias-models">
              {models
                .filter((model) =>
                  selected.every((environment) => !Object.hasOwn(environment.aliases ?? {}, model)),
                )
                .map((model) => (
                  <option key={model} value={model} />
                ))}
            </datalist>
            <p className="text-xs text-muted-foreground">
              {gt`Blank cache rates use the input price. Enter 0 for free tokens. A mapped model’s usage counts as the model it maps to.`}
              {selected.length > 1
                ? ` ${gt`Mixed cells keep each environment’s rate until you edit them.`}`
                : ""}
            </p>
          </>
        )}
        {attempt ? (
          <div role="status" className="grid gap-1 text-xs">
            {attempt.destinations.map((destination) => {
              const result = attempt.results.get(destination.environmentId);
              return (
                <div key={destination.environmentId} className="flex justify-between gap-3">
                  <span dir="auto" className="truncate text-muted-foreground">
                    {destination.label}
                  </span>
                  <span
                    className={
                      result?.status === "failed"
                        ? "text-right text-destructive"
                        : "text-muted-foreground"
                    }
                  >
                    {result?.status === "failed"
                      ? gt`Not saved · ${{ error: result.error }}`
                      : result?.status === "saved"
                        ? gt`Saved`
                        : gt`Saving…`}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
      {hasChanges && !pending && (hasFailedSaves || errors.size > 0 || awaitingPrice.size > 0) ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {gt`Changes apply to ${{ destination: destinationLabel }}`}
          </span>
          <div className="flex flex-wrap justify-end gap-2">
            <Button ref={discardRef} size="sm" variant="ghost" onClick={discard}>
              {hasFailedSaves ? gt`Discard pending changes` : gt`Discard changes`}
            </Button>
            {attempt && hasFailedSaves ? (
              <Button size="sm" onClick={() => void save(attempt.draft, true)}>
                {gt`Retry failed saves`}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
