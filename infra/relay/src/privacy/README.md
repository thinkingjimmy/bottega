# privacy/

> L2 | Parent [Relay README](../../README.md)

The relay exports spans so that its operator can see if the service is healthy. A span must not show who uses the service.

- `spanPrivacy.ts`: `withPrivateSpans` wraps the tracer of one Worker entry point. A span keeps an attribute only when its key is in `RECORDED_SPAN_ATTRIBUTES`, is a tunnel reaper counter, or is the `server.address` of a provider in `RECORDED_SERVER_ADDRESSES`. A failure keeps its type name; the message, the stack and the error fields are dropped. Log lines do not become span events. Span links lose their attributes.
- `spanPrivacy.test.ts`: Sends user, environment and device identifiers through attributes, logs, errors and links, and checks that none of them reaches the tracer that exports.

## Rules

- Each Worker entry point applies `withPrivateSpans` as the last step of its pipeline: the HTTP handler, the cron handler and the two queue consumers in `worker.ts`, and the Durable Object calls in `hooks/HookInboxObject.ts`. A new entry point must do the same, or its spans leave unfiltered.
- A new attribute is not recorded until its key is in the list. Add a key only when its value is a count, a duration, a status, a flag, a route template, a continent, or a name from the code. Do not add a key whose value is an id of a user, an account, a device, an environment, a thread or a tunnel, a token, an address, a host name of a user's machine, a URL path, or free text.
- The list is the answer to "what can the operator see". `docs/operations/relay-observability.md` points to it.

[PROTOCOL]: Update this header when making changes.
