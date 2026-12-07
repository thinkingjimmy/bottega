/**
 * [INPUT]: A Cloudflare API token and account-scoped zone or inventory requests.
 * [OUTPUT]: Successful API pages and the ID of an active zone in the target account.
 * [POS]: Shared by the relay deployment preflight and the scheduled Connect census.
 * [PROTOCOL]: Update this header when making changes.
 */
export type FetchUrl = (url: URL, init: RequestInit) => Promise<Response>;

export const productionManagedTunnelName = /^t3coderelay-managedendpoint-prod-[0-9a-f]{16}$/;

interface Page<T> {
  success: boolean;
  result: T;
  result_info?: { page?: number; total_pages?: number; total_count?: number };
}

export function cloudflareReader(token: string, http: FetchUrl = fetch) {
  return async <T>(path: string, query: Record<string, string> = {}): Promise<Page<T>> => {
    const url = new URL(`https://api.cloudflare.com/client/v4${path}`);
    url.search = new URLSearchParams(query).toString();
    const response = await http(url, {
      headers: { authorization: `Bearer ${token}` },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("Cloudflare read failed.");
    const page = (await response.json()) as Page<T>;
    if (page.success !== true || page.result == null)
      throw new Error("Incomplete Cloudflare response.");
    return page;
  };
}

export async function* cloudflarePages<T>(
  read: ReturnType<typeof cloudflareReader>,
  path: string,
  query: Record<string, string>,
  perPage = 100,
) {
  for (let page = 1; ; page++) {
    const { result, result_info: info } = await read<T[]>(path, {
      ...query,
      per_page: String(perPage),
      page: String(page),
    });
    if (!Array.isArray(result) || (info?.page !== undefined && info.page !== page))
      throw new Error("Invalid Cloudflare page.");
    yield result;
    if (info?.total_pages === undefined ? result.length < perPage : page >= info.total_pages)
      return;
  }
}

export async function activeZoneId(
  read: ReturnType<typeof cloudflareReader>,
  account: string,
  name: string,
) {
  const zones = await read<
    Array<{ id: string; name: string; status: string; account?: { id: string } }>
  >("/zones", { name, "account.id": account });
  const zone = zones.result.find(
    (z) => z.name === name && z.account?.id === account && z.status === "active",
  );
  if (!zone?.id)
    throw new Error(`The deployment account must have access to the active ${name} zone.`);
  return zone.id;
}
