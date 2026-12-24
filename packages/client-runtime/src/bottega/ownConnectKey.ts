/**
 * [INPUT]: The client's connection runtime with its Bottega Connect signer.
 * [OUTPUT]: createOwnConnectKeyAtom: the thumbprint of the key this client signs in to every computer with. Undefined while it loads, null when the client has none.
 * [POS]: Who "this device" is in a computer's device list. The new-device notices leave this key out, on every connection mode: a paired session does not carry it.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { ManagedRelayDpopSigner } from "../relay/managedRelay.ts";

export function createOwnConnectKeyAtom<R, E>(runtime: Atom.AtomRuntime<R, E>) {
  const loadedAtom = runtime.atom(
    Effect.serviceOption(ManagedRelayDpopSigner).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed(null),
          onSome: (signer) => signer.thumbprint,
        }),
      ),
      Effect.orElseSucceed(() => null),
    ),
  );
  return Atom.make((get): string | null | undefined => {
    const loaded = get(loadedAtom);
    if (AsyncResult.isSuccess(loaded)) return loaded.value;
    return AsyncResult.isFailure(loaded) ? null : undefined;
  }).pipe(Atom.keepAlive, Atom.withLabel("own-connect-key"));
}
