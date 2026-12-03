# Usage

> L2 | Parent [Bottega Web](../)

- `settings.ts` defines the Usage route and the search targets for the report and model prices.
- `ThreadContextWindow.tsx` renders the thread's context meter, category counts and manual compaction action, and exports its meter, breakdown list, auto-compact note, and compact button for reuse.
- `contextBreakdown.ts` orders the provider's categories and reconciles them with newer usage in the same window.
- `contextUsageRing.logic.ts` derives the composer ring's adaptive urgency driver (most urgent of context window fill and provider usage limit) and verdict classification.
- `contextUsageRing.logic.test.ts` covers urgency tie-breaking, missing-data degradation, and pooled hub limits.
- `ComposerUsageRing.tsx` renders the composer's ring indicator beside the model selector and its verdict-first popover reusing `ThreadContextWindow` blocks alongside usage limits.

The report and model price editor each select their own environments. Opening the editor from a model's usage details starts with the report's selection when the editor has no pending changes.

[PROTOCOL]: Update this header when making changes.
