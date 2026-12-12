/**
 * [INPUT]: Expo NetworkState snapshots from expo-network.
 * [OUTPUT]: Normalized client-runtime NetworkTransport values for mobile connectivity.
 * [POS]: Isolates Bottega's cellular transport classification from inherited network-state.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { NetworkTransport } from "@t3tools/client-runtime/connection";
import type * as Network from "expo-network";

export function networkTransportFromState(state: Network.NetworkState): NetworkTransport {
  if (state.isConnected === false) {
    return "unknown";
  }
  switch (String(state.type)) {
    case "WIFI":
      return "wifi";
    case "CELLULAR":
      return "cellular";
    case "ETHERNET":
      return "ethernet";
    case "VPN":
      return "vpn";
    case "BLUETOOTH":
    case "WIMAX":
    case "OTHER":
      return "other";
    default:
      return "unknown";
  }
}
