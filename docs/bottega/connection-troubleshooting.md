# Connection troubleshooting

> L3 | Parent: [Bottega](../../README.md)
> [PROTOCOL]: Update this header when making changes.

## The host's tunnel is offline

Keep Bottega open on the host and check its connection status. If the host was asleep or offline, wake it and try again. If the host runs a proxy app such as Clash, see [A proxy app such as Clash blocks the tunnel](#a-proxy-app-such-as-clash-blocks-the-tunnel).

## Port 7844 is blocked on the host

The Cloudflare connector needs outbound access on port 7844. Ask the network administrator to check the host firewall or try a network that allows the connector. A proxy app can also block it; see [A proxy app such as Clash blocks the tunnel](#a-proxy-app-such-as-clash-blocks-the-tunnel).

## A proxy app such as Clash blocks the tunnel

Symptoms: the other device shows that the host's tunnel is offline. On the host, `~/.bottega/userdata/logs/relay-client.ndjson` keeps logging `Failed to dial a quic connection ... timeout: no recent network activity ... ip=198.18.x.x` and never logs `Relay client tunnel connection registered`.

Cause: the proxy app runs in TUN mode with fake-IP DNS. The tunnel's server name resolves to a fake `198.18.x.x` address, the traffic falls through to the final `MATCH` rule, and the proxy node does not carry port 7844. QUIC and the HTTP/2 fallback both use that port, so the fallback does not help.

To confirm, run `dig +short region1.v2.argotunnel.com` on the host. An answer that starts with `198.18.` means a proxy app answers the lookup.

To fix it in Clash Verge, on every computer that runs Bottega:

1. Open **Profiles**, right-click the active profile, and choose **Edit Rules**.
2. Add these four rules with **Prepend**, so they come before the profile's own rules:
   ```
   DOMAIN-SUFFIX,argotunnel.com,DIRECT
   DOMAIN-SUFFIX,cftunnel.com,DIRECT
   IP-CIDR,198.41.192.0/24,DIRECT,no-resolve
   IP-CIDR,198.41.200.0/24,DIRECT,no-resolve
   ```
3. Save. You do not need to change `fake-ip-filter`.

Do not put these rules in **Edit Merge**. Clash Verge 2.5 does not read `prepend-rules` there: the rules appear in the generated configuration but not in its `rules:` list, so they do nothing.

To verify, turn Bottega Connect off and on in **Settings > Sharing & access**, then check that `relay-client.ndjson` logs `Relay client tunnel connection registered`. The log keeps showing `198.18.x.x`; that is expected.

If the tunnel still does not connect, this network cannot reach Cloudflare's port 7844 directly. Route these four rules through a proxy node that supports UDP instead of `DIRECT`.

## The tunnel works but Bottega does not answer

Open Bottega on the host first. Check that the client and relay point to the same environment.

## Bottega on the host returned an error

The host answered but couldn't complete the request. A full disk on the host is one cause.

1. Check that the host has free disk space.
2. Restart Bottega on the host (`bottega service restart` for a background service).
3. If it keeps failing, copy the diagnostics from **Details** and look for the trace ID in Bottega's log on the host.

## The Connect address does not resolve or answer

Confirm the address on the host. Try again after the host reports that the connection is ready.

## This device can't reach the relay

Check the device's internet connection and retry. If only one network fails, check whether it blocks the relay.

## Sign-in, account, or link problems

Check that the host and the client are signed in with the same account, and that the environment is still connected.

## The clock is off

Set the date and time automatically on the host and the client, then try again.

## The host runs an older version

Check the host and client versions. Use builds of the same release and reconnect.

## The relay returned an error

Retry from the client. If the error persists, use the error detail in connection diagnostics to identify which part of the connection failed.
