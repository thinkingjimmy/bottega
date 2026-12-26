/**
 * [INPUT]: Clerk's useAuth/useUser/useClerk, useT3ConnectAccountPage, useT3ConnectAuthPrompt, hasCloudPublicConfig, settingsLayout.
 * [OUTPUT]: ConnectAccountSection — the Bottega Connect account in Settings (avatar, name, email, Manage, Sign out, or Sign in).
 * [POS]: Account and sign-in entry at the top of Sharing & access, with an anchor for settings search.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAuth, useClerk, useUser } from "@clerk/react";
import { resolveConnectAccountIdentity } from "@t3tools/shared/bottega/connect";
import { signOutAccount } from "../connect/connectRevocations";
import { useGT, useMessages } from "gt-react";

import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { useT3ConnectAccountPage } from "../../components/clerk/T3ConnectAccountPages";
import { useT3ConnectAuthPrompt } from "../../components/clerk/useT3ConnectAuthPrompt";
import { SettingsRow, SettingsSection } from "../../components/settings/settingsLayout";
import { Button } from "../../components/ui/button";

interface ConnectAccount {
  readonly name: string | null;
  readonly email: string | null;
  readonly imageUrl: string | null;
}

/** A signed-in account shows who it is and how to manage it; a signed-out one offers Sign in. */
function ConnectAccountRow({
  account,
  onManage,
  onSignOut,
  onSignIn,
}: {
  // Null when signed out.
  readonly account: ConnectAccount | null;
  readonly onManage: (() => void) | null;
  readonly onSignOut: () => void;
  readonly onSignIn: () => void;
}) {
  const gt = useGT();
  if (account === null) {
    return (
      <SettingsSection id="connect-account" title={gt`Account`}>
        <SettingsRow
          title={gt`Not signed in`}
          description={gt`Sign in to Bottega Connect to reach this computer from your phone and other devices.`}
          control={
            <Button size="sm" variant="outline" onClick={onSignIn}>
              {gt`Sign in`}
            </Button>
          }
        />
      </SettingsSection>
    );
  }
  const label = account.name ?? account.email ?? gt`Bottega Connect account`;
  return (
    <SettingsSection id="connect-account" title={gt`Account`}>
      <SettingsRow
        title={
          <span className="flex items-center gap-2.5">
            {account.imageUrl ? (
              <img src={account.imageUrl} alt="" className="size-6 shrink-0 rounded-full" />
            ) : (
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-2xs font-medium text-muted-foreground"
              >
                {label.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="min-w-0 truncate">{label}</span>
          </span>
        }
        description={account.name && account.email ? account.email : undefined}
        control={
          <>
            {onManage ? (
              <Button size="sm" variant="outline" onClick={onManage}>
                {gt`Manage account`}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost-muted" onClick={onSignOut}>
              {gt`Sign out`}
            </Button>
          </>
        }
      />
    </SettingsSection>
  );
}

export function ConnectAccountSection() {
  if (!hasCloudPublicConfig()) return null;
  return <ConfiguredConnectAccountSection />;
}

function ConfiguredConnectAccountSection() {
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const m = useMessages();
  const { open, portals } = useT3ConnectAccountPage();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  if (!isLoaded) return null;
  const identity = user ? resolveConnectAccountIdentity(user) : null;
  return (
    <>
      <ConnectAccountRow
        account={
          isSignedIn && identity
            ? {
                name: identity.name,
                email: identity.email,
                imageUrl: identity.avatarUrl,
              }
            : null
        }
        onManage={open ? () => open() : null}
        onSignOut={() => void signOutAccount(m, () => clerk.signOut())}
        onSignIn={openAuthPrompt}
      />
      {portals}
    </>
  );
}
