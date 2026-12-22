/**
 * [INPUT]: Has no runtime dependencies
 * [OUTPUT]: Exports LIST_PRICES_USD (the yearly list price of each plan in US dollars) and listPrice (the amount as the site shows it)
 * [POS]: The only file of the website that holds a price; the pricing page and llms.txt read it, and no catalog repeats an amount
 * [PROTOCOL]: Update this header when making changes.
 */

export const LIST_PRICES_USD = { free: 0, basic: 30, pro: 50 } as const;
export type PricedPlanId = keyof typeof LIST_PRICES_USD;

export function listPrice(plan: PricedPlanId): string {
  return `$${LIST_PRICES_USD[plan]}`;
}
