/**
 * [INPUT]: The proxy that the system picks for an address, and the address that its DNS gives for it.
 * [OUTPUT]: Whether a proxy on this computer or on its router carries the traffic.
 * [POS]: The decision of networkProxy.ts, without Electron.
 * [PROTOCOL]: Update this header when making changes.
 */
/** 198.18.0.0/15 is never on the internet. A proxy that takes over the network answers DNS with it. */
const isStandInAddress = (address: string) => /^198\.1[89]\./u.test(address);

export async function isBehindProxy(
  url: string,
  deps: {
    readonly resolveProxy: (url: string) => Promise<string>;
    readonly lookup: (host: string) => Promise<ReadonlyArray<{ readonly address: string }>>;
  },
): Promise<boolean> {
  const [proxy, addresses] = await Promise.all([
    deps.resolveProxy(url).catch(() => "DIRECT"),
    deps.lookup(new URL(url).hostname).catch(() => []),
  ]);
  return (
    !proxy.trim().toUpperCase().startsWith("DIRECT") ||
    addresses.some(({ address }) => isStandInAddress(address))
  );
}
