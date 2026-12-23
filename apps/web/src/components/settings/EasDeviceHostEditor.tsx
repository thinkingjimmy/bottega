/**
 * [INPUT]: Expo account checks, device host configuration, and secret sources.
 * [OUTPUT]: EasDeviceHostEditor for adding and editing an Expo host.
 * [POS]: Settings dialog opened from the device source list.
 * [PROTOCOL]: Update this header when making changes.
 */

import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import { type M, msg, T, useGT, useMessages } from "gt-react";
import { type ReactNode, useId, useRef, useState } from "react";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DeviceEasAccount, EasDeviceHostConfig } from "@t3tools/contracts/device";
import {
  isSecretReference,
  type SettingsSecretValue,
} from "@t3tools/contracts/settingsSecretValue";
import { CheckIcon, ChevronRightIcon, InfoIcon, XIcon } from "lucide-react";

import { deviceEasAccountCheck, deviceEnvironment } from "../../state/device";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { parseEasDeviceHostDraft } from "./easDeviceHostsSettings.logic";
import { SecretSourceInput, useSecretSources } from "./SecretSourceInput";

const FROM_THREAD_PROJECT = "thread-project";

const CREDENTIAL_MESSAGES: Record<DeviceEasAccount["credentialSource"], string> = {
  settings: msg("Signed in with the access token"),
  env: msg("Signed in with the server's EXPO_TOKEN"),
  "eas-login": msg("Signed in with the server's eas login"),
};

const failureMessage = (cause: Cause.Cause<unknown>, m: M) => {
  const error = Cause.squash(cause);
  return error instanceof Error ? (thrownErrorMessage(error, m) ?? error.message) : String(error);
};

type AccountCheck =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "signed-in"; account: DeviceEasAccount }
  | { status: "failed"; error: string };

function ExpoHostHelp({ label, children }: { label: string; children: ReactNode }) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="icon-micro"
            variant="ghost-muted"
            aria-label={gt`Help for ${{ setting: label }}`}
          >
            <InfoIcon aria-hidden className="size-3.5" />
          </Button>
        }
      />
      <TooltipPopup role="tooltip" side="bottom" align="start">
        {children}
      </TooltipPopup>
    </Tooltip>
  );
}

export function EasDeviceHostEditor(props: {
  environmentId: EnvironmentId;
  host: EasDeviceHostConfig;
  isNew: boolean;
  /** Another client or an agent removed the host being edited, and saving would add it back. */
  removed: boolean;
  busy: boolean;
  onSave: (host: EasDeviceHostConfig) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const check = useAtomCommand(deviceEnvironment.easAccount, { reportFailure: false });
  const [draft, setDraft] = useState(props.host);
  const formId = useId();
  const tokenId = `${formId}-token`;
  const secretSources = useSecretSources(props.environmentId);
  const [tokenValid, setTokenValid] = useState(true);
  const [tokenInputKey, setTokenInputKey] = useState(0);
  // A saved token arrives redacted; only a replacement or a clear changes it.
  const [token, setToken] = useState<
    { kind: "saved" } | { kind: "new"; value: SettingsSecretValue } | { kind: "cleared" }
  >(props.host.accessToken ? { kind: "saved" } : { kind: "cleared" });
  // Checking on open names the saved project and shows a rejected credential
  // before anything is changed. A manual check or a token edit replaces it.
  const openCheck = useAtomValue(
    deviceEasAccountCheck({
      environmentId: props.environmentId,
      input: props.host.accessToken
        ? props.isNew
          ? {}
          : { hostId: props.host.id }
        : { accessToken: "" },
    }),
  );
  const [checked, setAccount] = useState<AccountCheck | null>(null);
  const account: AccountCheck =
    checked ??
    (openCheck._tag === "Initial" || openCheck.waiting
      ? { status: "checking" }
      : openCheck._tag === "Success"
        ? { status: "signed-in", account: openCheck.value }
        : { status: "failed", error: failureMessage(openCheck.cause, m) });
  const next: EasDeviceHostConfig = {
    ...draft,
    label: draft.label.trim(),
    accessToken:
      token.kind === "saved" ? props.host.accessToken : token.kind === "new" ? token.value : "",
  };
  const valid = tokenValid && Option.isSome(parseEasDeviceHostDraft(next));
  // Why Save is off, for the limits the fields' ranges do not show.
  const problem = valid
    ? null
    : !tokenValid
      ? gt`Enter a valid secret reference.`
      : draft.maxSessionMinutes > 0 && draft.idleMinutes >= draft.maxSessionMinutes
        ? gt`Idle minutes must be smaller than session minutes.`
        : gt`Give the host a label and limits within the ranges shown.`;
  const apps = account.status === "signed-in" ? account.account.apps : [];

  // A check answers for the credential it was asked about: a later check or a
  // token edit makes an earlier answer stale.
  const latestCheck = useRef(0);
  const resetAccount = () => {
    latestCheck.current++;
    setAccount({ status: "idle" });
  };
  const requestCheck = async () => {
    const run = ++latestCheck.current;
    const result = await check({
      environmentId: props.environmentId,
      input: {
        ...(token.kind === "saved" && !props.isNew ? { hostId: props.host.id } : {}),
        // A cleared token is sent as empty, so the check does not fall back to
        // the saved one that Save is about to drop.
        ...(token.kind === "new"
          ? { accessToken: token.value }
          : token.kind === "cleared"
            ? { accessToken: "" }
            : {}),
      },
    });
    if (run !== latestCheck.current) return;
    setAccount(
      result._tag === "Success"
        ? { status: "signed-in", account: result.value }
        : { status: "failed", error: failureMessage(result.cause, m) },
    );
  };
  const checkAccount = () => {
    setAccount({ status: "checking" });
    void requestCheck();
  };

  const limit = (
    field: "maxSessionMinutes" | "idleMinutes" | "maxConcurrentSessions",
    label: string,
    max: number,
  ) => {
    const id = `${formId}-${field}`;
    const units = field !== "maxConcurrentSessions";
    return (
      <div className="grid gap-1.5 min-[440px]:row-span-2 min-[440px]:grid-rows-subgrid">
        <label htmlFor={id} className="self-end font-medium">
          {label}
        </label>
        <InputGroup size="lg">
          <InputGroupInput
            id={id}
            type="number"
            min={1}
            max={max}
            value={Number.isNaN(draft[field]) ? "" : draft[field]}
            aria-describedby={units ? `${id}-unit` : undefined}
            disabled={props.busy}
            onChange={(event) => {
              const value = event.target.valueAsNumber;
              setDraft((current) => ({ ...current, [field]: value }));
            }}
          />
          {units ? (
            <InputGroupAddon align="inline-end" id={`${id}-unit`}>
              <span className="text-muted-foreground text-xs">
                <T>Minutes</T>
              </span>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
      </div>
    );
  };
  const title = props.isNew ? gt`Add Expo host` : gt`Edit Expo host`;
  const projectLabel = gt`Expo project`;
  const limitsLabel = gt`Runtime limits`;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !props.busy) props.onClose();
      }}
    >
      <DialogPopup showCloseButton={false}>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && !props.busy && !props.removed) props.onSave(next);
          }}
        >
          <DialogHeader>
            <div className="flex items-center gap-1">
              <DialogTitle>{title}</DialogTitle>
              <ExpoHostHelp label={title}>
                <T>The environment's server signs in to Expo and starts the sessions.</T>{" "}
                <T>Expo Simulators needs a paid Expo account.</T>
              </ExpoHostHelp>
            </div>
          </DialogHeader>
          <DialogPanel>
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">
                <T>Name</T>
              </span>
              <Input
                autoFocus
                required
                value={draft.label}
                disabled={props.busy}
                onChange={(event) => {
                  const label = event.target.value;
                  setDraft((current) => ({ ...current, label }));
                }}
              />
            </label>
            <section className="space-y-2 text-sm">
              <h3 className="font-medium">
                <T>Expo account</T>
              </h3>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/30 px-3 py-2.5">
                <div role="status" className="flex min-w-0 flex-1 items-center gap-2.5">
                  {account.status === "signed-in" ? (
                    <>
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                        <CheckIcon aria-hidden className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="wrap-anywhere font-semibold">{account.account.signedInAs}</p>
                        <p className="text-muted-foreground text-xs">
                          {m(CREDENTIAL_MESSAGES[account.account.credentialSource])}
                        </p>
                      </div>
                    </>
                  ) : (
                    <p className="wrap-anywhere text-muted-foreground text-xs">
                      {account.status === "failed"
                        ? account.error
                        : account.status === "checking"
                          ? gt`Checking the Expo account…`
                          : gt`Check the Expo account before choosing a project.`}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={props.busy || !tokenValid || account.status === "checking"}
                  onClick={checkAccount}
                >
                  {account.status === "checking" ? <Spinner size="xs" /> : null}{" "}
                  <T>Check account</T>
                </Button>
              </div>
              <details className="group">
                <summary className="flex min-h-8 w-fit cursor-pointer list-none items-center gap-1 rounded-sm text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  <ChevronRightIcon
                    aria-hidden
                    className="size-3.5 group-open:rotate-90 rtl:rotate-180"
                  />
                  <T>Set access token (optional)</T>
                </summary>
                <div className="mt-1.5 space-y-1.5">
                  <div className="flex items-center gap-1">
                    <label htmlFor={tokenId} className="font-medium">
                      <T>Expo access token</T>
                    </label>
                    <ExpoHostHelp label={gt`Expo access token`}>
                      <T>Without a token here, the server uses EXPO_TOKEN, then its eas login.</T>
                    </ExpoHostHelp>
                  </div>
                  <div className="flex items-center gap-2">
                    <SecretSourceInput
                      key={tokenInputKey}
                      id={tokenId}
                      aria-label={gt`Expo access token`}
                      className="min-w-0 flex-1"
                      configured={
                        token.kind === "saved" && typeof props.host.accessToken === "string"
                      }
                      value={
                        token.kind === "new"
                          ? token.value
                          : token.kind === "saved" && isSecretReference(props.host.accessToken)
                            ? props.host.accessToken
                            : ""
                      }
                      sources={secretSources}
                      environmentId={props.environmentId}
                      onValidityChange={(valid) => {
                        setTokenValid(valid);
                        resetAccount();
                      }}
                      onSecretChange={(secret) => {
                        setToken(secret ? { kind: "new", value: secret } : { kind: "cleared" });
                        resetAccount();
                      }}
                      disabled={props.busy}
                      placeholder={gt`Optional`}
                      onChange={(event) => {
                        const value = event.target.value;
                        // Emptying the field is not clearing the saved token; the
                        // Clear button is, so a saved token comes back here.
                        setToken(
                          value
                            ? { kind: "new", value }
                            : props.host.accessToken
                              ? { kind: "saved" }
                              : { kind: "cleared" },
                        );
                        resetAccount();
                      }}
                    />
                    {token.kind !== "cleared" ? (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost-destructive"
                        disabled={props.busy}
                        aria-label={gt`Clear access token`}
                        onClick={() => {
                          setToken({ kind: "cleared" });
                          setTokenValid(true);
                          setTokenInputKey((key) => key + 1);
                          resetAccount();
                        }}
                      >
                        <XIcon className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </details>
            </section>
            <div className="space-y-1.5 text-sm">
              <div className="flex items-center gap-1">
                <label htmlFor={`${formId}-project`} className="font-medium">
                  {projectLabel}
                </label>
                <ExpoHostHelp label={projectLabel}>
                  <T>
                    Sessions bill the project's Expo account. "From the thread's project" reads
                    extra.eas.projectId from the project's app config.
                  </T>
                </ExpoHostHelp>
              </div>
              <Select
                value={draft.appId ?? FROM_THREAD_PROJECT}
                disabled={props.busy}
                onValueChange={(value) => {
                  if (typeof value !== "string") return;
                  setDraft((current) => {
                    const { appId: _, ...rest } = current;
                    return value === FROM_THREAD_PROJECT ? rest : { ...rest, appId: value };
                  });
                }}
              >
                <SelectTrigger id={`${formId}-project`}>
                  <SelectValue>
                    {(value: string) =>
                      value === FROM_THREAD_PROJECT
                        ? gt`From the thread's project`
                        : (apps.find((app) => app.id === value)?.fullName ?? value)
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value={FROM_THREAD_PROJECT}>
                    <T>From the thread's project</T>
                  </SelectItem>
                  {draft.appId && !apps.some((app) => app.id === draft.appId) ? (
                    <SelectItem value={draft.appId}>{draft.appId}</SelectItem>
                  ) : null}
                  {apps.map((app) => (
                    <SelectItem key={app.id} value={app.id}>
                      {app.fullName}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
            <section className="space-y-1.5 text-sm">
              <div className="flex items-center gap-1">
                <h3 className="font-medium">{limitsLabel}</h3>
                <ExpoHostHelp label={limitsLabel}>
                  <T>
                    Sessions can run for up to 115 minutes. The idle timeout must be shorter than
                    the session limit.
                  </T>
                </ExpoHostHelp>
              </div>
              <div className="grid gap-x-3 gap-y-1.5 min-[440px]:grid-cols-3">
                {limit("maxConcurrentSessions", gt`Sessions at once`, 20)}
                {limit("maxSessionMinutes", gt`Session limit`, 115)}
                {limit("idleMinutes", gt`Idle timeout`, 60)}
              </div>
            </section>
            {props.isNew ? null : (
              <DialogDescription>
                <T>Saving restarts this host and stops its running sessions.</T>
              </DialogDescription>
            )}
            {problem === null ? null : (
              <p className="text-xs text-destructive" role="alert">
                {problem}
              </p>
            )}
            {props.removed ? (
              <p className="text-xs text-destructive" role="alert">
                <T>This device host no longer exists.</T>
              </p>
            ) : null}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={props.busy} onClick={props.onClose}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={props.busy || !valid || props.removed}>
              {props.busy ? <Spinner size="xs" /> : null} <T>Save host</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
