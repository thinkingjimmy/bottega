# First environment setup

> L2 | Parent [Bottega Mobile](../../../../README.md)

- `FirstEnvironmentGate.tsx` shows setup until the first saved environment connects, then opens Home.
- `FirstEnvironmentFlow.tsx` keeps the setup pages, in-progress connection, and back behavior together.
- `FirstEnvironmentScreen.tsx` draws the shared safe-area layout, wordmark, desktop-inspired background, and welcome page (Bottega account primary when cloud is configured, with Wi-Fi QR and manual options).
- `FirstEnvironmentPairing.tsx` validates manual inputs and submits scanned or entered pairing links.
- `FirstEnvironmentCloud.tsx` uses native account sign-in and discovers the signed-in account's devices.
- `FirstEnvironmentStatus.tsx` shows connection progress, approval, and recovery.

The setup gate waits for the saved catalog to load. A first connection pending approval stays in setup after a restart. An existing saved environment can open Home while offline. The welcome screen reuses the launch textures and the Bottega wordmark.

[PROTOCOL]: Update this header when making changes.
