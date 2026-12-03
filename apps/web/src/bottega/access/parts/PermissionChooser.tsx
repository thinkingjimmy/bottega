/**
 * [INPUT]: The permissions this session holds and the grant a new device would receive.
 * [OUTPUT]: A one-line permission picker, custom scope checkboxes, and the cannot-change notice.
 * [POS]: Shared by Wi-Fi pairing and device approval in Sharing & access.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AuthStandardClientScopes,
  AuthTerminalOperateScope,
  type AuthGrantScope,
} from "@t3tools/contracts";
import { AUTH_SCOPE_OPTIONS } from "@t3tools/shared/authScopeOptions";
import { T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, LockIcon } from "lucide-react";
import { useState } from "react";

import { togglePairingScopeSelection } from "~/components/settings/ConnectionsSettings.logic";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { READ_ONLY_SCOPES, type PermissionPreset, type WifiGrant } from "../accessState";

export const STANDARD_GRANT: WifiGrant = {
  preset: "standard",
  label: "",
  scopes: AuthStandardClientScopes,
};

export function usePermissionLabels() {
  const gt = useGT();
  return {
    standard: gt("Full control", { $context: "device permission preset" }),
    "read-only": gt("Read only"),
    custom: gt("Custom"),
  } satisfies Record<PermissionPreset, string>;
}

/** The permission a new device gets. `fixed` shows the grant without letting it change. */
export function PermissionChooser({
  subject,
  grant,
  held,
  fixed = false,
  withName = false,
  onChange,
}: {
  readonly subject: string;
  readonly grant: WifiGrant;
  /** Scopes this session holds; a device can never get more. */
  readonly held: ReadonlyArray<string>;
  readonly fixed?: boolean;
  readonly withName?: boolean;
  readonly onChange?: (grant: WifiGrant) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const labels = usePermissionLabels();
  const [customScopes, setCustomScopes] = useState<ReadonlyArray<AuthGrantScope> | null>(
    grant.preset === "custom" ? grant.scopes : null,
  );
  const [draftLabel, setDraftLabel] = useState(grant.label);
  const allowed = AUTH_SCOPE_OPTIONS.filter(({ scope }) => held.includes(scope));

  function commitLabel() {
    const trimmed = draftLabel.trim();
    if (trimmed !== grant.label) onChange?.({ ...grant, label: trimmed });
  }
  const descriptions: Record<PermissionPreset, string> = {
    standard: gt("View projects and conversations, reply to agents, and start tasks."),
    "read-only": gt("View projects, conversations, and terminal output."),
    custom: gt("Choose what this device can do."),
  };

  function selectPreset(preset: PermissionPreset) {
    const scopes =
      preset === "custom"
        ? (customScopes ?? grant.scopes)
        : preset === "read-only"
          ? READ_ONLY_SCOPES
          : AuthStandardClientScopes;
    onChange?.({ ...grant, preset, scopes });
  }

  return (
    <div className="grid w-full gap-2.5 rounded-lg border border-border bg-muted/40 px-3.5 py-3">
      <p className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
        {fixed ? (
          gt("{device} will get {permission} access", {
            device: subject,
            permission: labels[grant.preset],
          })
        ) : (
          <>
            <span>{gt("{device} will get", { device: subject })}</span>
            <Menu>
              <MenuTrigger
                aria-label={gt("Permission")}
                render={<Button size="xs" variant="outline" />}
              >
                {labels[grant.preset]}
                <ChevronDownIcon aria-hidden />
              </MenuTrigger>
              <MenuPopup align="start" side="bottom">
                <MenuRadioGroup
                  value={grant.preset}
                  onValueChange={(next) => selectPreset(next as PermissionPreset)}
                >
                  {(["standard", "read-only", "custom"] as const).map((preset) => (
                    <MenuRadioItem key={preset} value={preset} closeOnClick>
                      <span className="grid gap-0.5">
                        <span className="font-medium">{labels[preset]}</span>
                        <span className="text-xs text-muted-foreground">
                          {descriptions[preset]}
                        </span>
                      </span>
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
            <span>{gt("access", { $context: "after a permission name in a sentence" })}</span>
          </>
        )}
      </p>
      {!fixed && grant.preset === "custom" ? (
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          {allowed.map(({ scope, title }) => (
            <label key={scope} className="flex cursor-pointer items-center gap-2">
              <Checkbox
                checked={grant.scopes.includes(scope)}
                onCheckedChange={(checked) => {
                  const scopes = togglePairingScopeSelection(grant.scopes, scope, checked);
                  setCustomScopes(scopes);
                  onChange?.({ ...grant, scopes });
                }}
              />
              {m(title)}
            </label>
          ))}
          {grant.scopes.includes(AuthTerminalOperateScope) ? (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              <T>
                Terminal commands can read or change files within the server account’s permissions.
              </T>
            </p>
          ) : null}
          {grant.scopes.length === 0 ? (
            <p role="alert" className="text-xs text-destructive sm:col-span-2">
              <T>Select at least one permission.</T>
            </p>
          ) : null}
        </div>
      ) : null}
      {withName && !fixed ? (
        <label className="grid max-w-72 gap-1.5">
          <span className="text-muted-foreground">
            <T>Device name (optional)</T>
          </span>
          <Input
            value={draftLabel}
            placeholder={gt("For example, Living room iPad")}
            onChange={(event) => setDraftLabel(event.target.value)}
            onBlur={commitLabel}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitLabel();
              }
            }}
          />
        </label>
      ) : null}
      <p className="flex items-start gap-1.5 font-semibold text-warning-foreground">
        <LockIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {fixed ? (
          <T>Account connections always get full control. You can remove the device anytime.</T>
        ) : (
          <T>
            Access can’t be changed after connecting. To change it, remove the device and connect
            again.
          </T>
        )}
      </p>
    </div>
  );
}
