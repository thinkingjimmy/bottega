# Mobile workspace design

> L2 | Parent [Bottega Mobile](../../../../README.md)

- `WorkspaceDetailPanel.tsx` gives conversations, their inspector, and Settings the same inset surface.
- [`inspector/`](./inspector/) holds the thread inspector launcher and compact Android subagent rows.
- `ThreadHomeChrome.tsx` shares the workspace wordmark, project filter sheet, and floating actions across platforms and draws the Android thread header.
- `AndroidThreadSearch.tsx` displays full-screen thread search with a floating input, clear control, and separate close button.
- `AndroidPickerOverlay.tsx` positions pickers and runs selected actions after native sheets dismiss.
- `AndroidModelDirectory.tsx` docks search, providers, and the model list above reasoning and speed controls.
- `AndroidReasoningSlider.tsx` displays reasoning levels on a stepped track with touch and accessibility controls.
- `AndroidComposerChoices.tsx` groups Android attachments and creation in a bottom sheet and provides runtime permission controls for both platforms.
- [`thread-details/`](./thread-details/) presents workspace and Git actions in the same floating card on iOS and Android.

[PROTOCOL]: Update this header when making changes.
