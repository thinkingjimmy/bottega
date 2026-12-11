import * as Socket from "effect/socket/Socket";

// bottega: Non-iOS builds keep wsTicket upgrades unless a native header-capable module is wired.
export const supportsDirectHeaders = false;

// bottega: No-op when native startup preconnect is absent.
export function discardPreconnectedSockets(): void {}

export const layer = Socket.layerWebSocketConstructorGlobal;
