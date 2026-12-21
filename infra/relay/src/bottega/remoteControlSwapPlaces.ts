/**
 * [INPUT]: The swap table, the link table and the allocation table.
 * [OUTPUT]: The SQL that says what an unconfirmed swap means to every other reader: awaitsSwapConfirmation and providerKindForClients for a link row, and holdsOwnPlace for the account's count.
 * [POS]: Bottega Connect "switch to this computer": the one definition of "the new computer is not usable yet" and of "the two computers hold one place". A file of its own, so the inherited modules do not import the module that imports them.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, eq, exists, isNull, notExists, sql, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";

import { relayEnvironmentLinks, relayManagedEndpointAllocations } from "../persistence/schema.ts";
import { relayBottegaRemoteControlSwaps } from "./schema.ts";

const allocation = relayManagedEndpointAllocations;
const link = relayEnvironmentLinks;
const swap = relayBottegaRemoteControlSwaps;

const unconfirmedSwap = (...conditions: ReadonlyArray<SQL | undefined>) =>
  new QueryBuilder()
    .select({ requestId: swap.requestId })
    .from(swap)
    .where(and(isNull(swap.confirmedAt), ...conditions));

const swapToThisLink = exists(
  unconfirmedSwap(eq(swap.userId, link.userId), eq(swap.environmentId, link.environmentId)),
);

/**
 * True for the link of the new computer of an unconfirmed swap, read in the statement that
 * reads the link. Such a computer is not on: nothing connects to it and it holds no place.
 * An expired swap counts until its withdrawal turned the link off.
 */
export const awaitsSwapConfirmation = sql<boolean>`${swapToThisLink}`;

/** What the account's devices read as a link's provider: a computer that is not usable reads as off. */
export const providerKindForClients = sql<string>`case when ${swapToThisLink} then 'manual' else ${link.endpointProviderKind} end`;

/**
 * True for an allocation that takes a place of its own while `environmentId` asks for one.
 * The new computer of an unconfirmed swap takes none, for anybody. The computer it replaces
 * takes none only for a request of that new computer that names the swap; the caller has
 * checked that the swap is live.
 */
export const holdsOwnPlace = (input: {
  readonly environmentId: string;
  readonly swapRequestId?: string | undefined;
}) =>
  and(
    notExists(
      unconfirmedSwap(
        eq(swap.userId, allocation.userId),
        eq(swap.environmentId, allocation.environmentId),
      ),
    ),
    input.swapRequestId === undefined
      ? undefined
      : notExists(
          unconfirmedSwap(
            eq(swap.requestId, input.swapRequestId),
            eq(swap.userId, allocation.userId),
            eq(swap.environmentId, input.environmentId),
            eq(swap.replacedEnvironmentId, allocation.environmentId),
          ),
        ),
  );
