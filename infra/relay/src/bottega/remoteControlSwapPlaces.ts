/**
 * [INPUT]: The swap table and the allocation table.
 * [OUTPUT]: holdsOwnPlace: the condition that keeps the two computers of an unconfirmed swap at one place in the account's count.
 * [POS]: Bottega Connect "switch to this computer": the one call ManagedTunnelLimits makes. A file of its own, so the limits do not import the module that imports them.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, eq, isNull, notExists } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";

import { relayManagedEndpointAllocations } from "../persistence/schema.ts";
import { relayBottegaRemoteControlSwaps } from "./schema.ts";

const allocation = relayManagedEndpointAllocations;
const swap = relayBottegaRemoteControlSwaps;

const unconfirmedSwapOf = (condition: ReturnType<typeof eq>) =>
  new QueryBuilder()
    .select({ requestId: swap.requestId })
    .from(swap)
    .where(and(eq(swap.userId, allocation.userId), isNull(swap.confirmedAt), condition));

/**
 * True for an allocation that takes a place of its own while `environmentId` asks for one.
 * The new computer of an unconfirmed swap takes none: the computer it replaces holds the
 * place for both. For that new computer itself, the computer it replaces takes none either,
 * so its link passes on a full account.
 */
export const holdsOwnPlace = (environmentId: string) =>
  and(
    notExists(unconfirmedSwapOf(eq(swap.environmentId, allocation.environmentId))),
    notExists(
      unconfirmedSwapOf(
        and(
          eq(swap.replacedEnvironmentId, allocation.environmentId),
          eq(swap.environmentId, environmentId),
        )!,
      ),
    ),
  );
