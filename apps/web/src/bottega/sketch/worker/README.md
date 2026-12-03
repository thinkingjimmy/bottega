# worker/

> L2 | Parent: [Sketch](../)

- `client.ts`: Provides a single-batch eraser client with lossless pending sweeps and final/cancel fencing.
- `coverage.worker.ts`: Provides preview/final worker replies and transferable, privately owned result buffers.
- `engine.ts`: Provides an incremental processor returning only newly allocated blocks and stable references.
- `protocol.ts`: Provides owner/revision/request-fenced worker request and response DTOs.

Only dedicated response buffers transfer; published source and history buffers remain attached.

[PROTOCOL]: Update this header when making changes.
