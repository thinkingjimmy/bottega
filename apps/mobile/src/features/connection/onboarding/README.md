# First environment setup

> L2 | Parent [Bottega Mobile](../../../../README.md)

- `FirstEnvironmentGate.tsx` shows setup until the first saved environment connects, then opens Home.
- `FirstEnvironmentFlow.tsx` keeps the setup pages, in-progress connection, and back behavior together.
- `FirstEnvironmentLayout.logic.ts` resolves Portrait vs Foldable/iPad welcome-split and centered-sky geometry, plus device sorting and verification helpers.
- `FirstEnvironmentPrimitives.tsx` provides Bottega's 6/8/10/14px onboarding buttons, back button, brand lockup, provider marks, and the wide welcome workspace preview.
- `FirstEnvironmentScreen.tsx` draws the adaptive sky backdrop, hinge-safe wide welcome split, centered-sky subpage layout, portrait welcome, and inline notice.
- `FirstEnvironmentAuth.tsx` implements Bottega's custom native sign-in (Apple, Google, email + 6-digit OTP) on top of `@clerk/expo` headless hooks.
- `FirstEnvironmentPairing.tsx` validates grouped manual inputs and scans QR codes with `FrostedCutout`.
- `FirstEnvironmentCloud.tsx` discovers the signed-in account's computers into a single unified list card with a borderless account footnote.
- `FirstEnvironmentStatus.tsx` renders a unified device identity + approval code / single-spinner progress / expanded diagnostics card.

The setup gate waits for the saved catalog to load. A first connection pending approval stays in setup after a restart. An existing saved environment can open Home while offline.

[PROTOCOL]: Update this header when making changes.
