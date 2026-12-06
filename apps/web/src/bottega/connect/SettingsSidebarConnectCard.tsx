/**
 * [INPUT]: Clerk auth state, online device counts, and active Settings route.
 * [OUTPUT]: Top Settings sidebar Connect/Account entry card below Search.
 * [POS]: Mounted in SettingsSidebarNav.tsx above all settings groups.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth, useUser } from "@clerk/react";
import { BOTTEGA_MARK_PATH, BOTTEGA_MARK_VIEWBOX } from "@t3tools/shared/bottega/mark";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { cn } from "~/lib/utils";
import {
  useEnvironments,
  usePrimaryEnvironmentId,
  useRetainedRelayEnvironments,
} from "~/state/environments";
import { isDesktopLocalConnectionTarget } from "~/connection/desktopLocal";
import { part, plural, useGT } from "gt-react";

interface SettingsSidebarConnectCardProps {
  readonly active: boolean;
  readonly onSelect: () => void;
  readonly onPreload?: () => void;
}

export function SettingsSidebarConnectCard(props: SettingsSidebarConnectCardProps) {
  if (!isHidden("environments-page")) return null;
  if (!hasCloudPublicConfig()) {
    return (
      <SidebarConnectCardShell
        {...props}
        signedIn={false}
        email={null}
        avatar={null}
        onlineCount={0}
      />
    );
  }
  return <ConfiguredSidebarConnectCard {...props} />;
}

function ConfiguredSidebarConnectCard(props: SettingsSidebarConnectCardProps) {
  const { isSignedIn } = useAuth();
  const { user } = useUser();
  const primaryId = usePrimaryEnvironmentId();
  const { environments } = useEnvironments();
  const relayEnvs = useRetainedRelayEnvironments();

  const onlineIds = new Set<string>();
  for (const env of environments) {
    if (
      env.environmentId !== primaryId &&
      !isDesktopLocalConnectionTarget(env.entry.target) &&
      env.entry.enabled &&
      env.connection.phase === "connected"
    ) {
      onlineIds.add(env.environmentId);
    }
  }
  for (const [id, entry] of relayEnvs) {
    if (id !== primaryId && entry.availability === "online") {
      onlineIds.add(id);
    }
  }

  return (
    <SidebarConnectCardShell
      {...props}
      signedIn={Boolean(isSignedIn)}
      email={user?.primaryEmailAddress?.emailAddress ?? user?.fullName ?? null}
      avatar={user?.hasImage ? user.imageUrl : null}
      onlineCount={onlineIds.size}
    />
  );
}

function SidebarConnectCardShell({
  active,
  signedIn,
  email,
  avatar,
  onlineCount,
  onSelect,
  onPreload,
}: SettingsSidebarConnectCardProps & {
  readonly signedIn: boolean;
  readonly email: string | null;
  readonly avatar: string | null;
  readonly onlineCount: number;
}) {
  const gt = useGT();
  const initial = (email ?? "B").charAt(0).toUpperCase();
  const subtitle = signedIn
    ? onlineCount > 0
      ? gt`${plural(
          { count: onlineCount },
          {
            one: "1 device online",
            other: part`${{ count: onlineCount }} devices online`,
          },
        )}`
      : gt`Ready to connect`
    : gt`Use this computer anywhere`;

  return (
    <button
      type="button"
      data-settings-section="/settings/access"
      aria-current={active ? "page" : undefined}
      onPointerEnter={onPreload}
      onFocus={onPreload}
      onClick={onSelect}
      className={cn(
        "my-0.5 flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        active
          ? "border-border bg-accent/80 shadow-xs dark:border-foreground/20 dark:bg-card"
          : "border-border/60 bg-background/70 hover:border-border hover:bg-accent/50 dark:bg-card/50 dark:hover:bg-card",
      )}
    >
      {signedIn ? (
        avatar ? (
          <img src={avatar} alt="" className="size-7 shrink-0 rounded-full object-cover" />
        ) : (
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-full bg-foreground text-xs font-bold text-background"
          >
            {initial}
          </span>
        )
      ) : (
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-md bg-foreground text-background"
        >
          <svg className="size-4" viewBox={BOTTEGA_MARK_VIEWBOX} fill="currentColor">
            <path d={BOTTEGA_MARK_PATH} />
          </svg>
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-foreground">
          {signedIn ? (email ?? gt`Bottega account`) : gt`Sign in to Bottega`}
        </span>
        <span className="block truncate text-2xs text-muted-foreground">{subtitle}</span>
      </span>
    </button>
  );
}
