# App UI

<!--
[INPUT]: The host-provided CSS variables and UI SDK Web Components.
[OUTPUT]: Patterns for usable controls and layouts in App frames.
[POS]: UI reference for the built-in Create App skill.
[PROTOCOL]: Update this header when making changes.
-->

The host injects the SDK, `tokens.css`, and the UI component loader. Use `<ui-*>` tags with their native controls. The loader registers the components when their tags appear. Keep dependencies and assets local.

Use `--bg`, `--bg-subtle`, and `--bg-elevated` for surfaces, `--fg` and `--fg-muted` for text, `--border` for dividers, and `--accent` with `--accent-fg` for the main action. Use `--danger`, `--success`, and `--warning` for states. Use the `--radius-*`, `--space-1` through `--space-8`, `--text-*`, `--font-sans`, and `--font-mono` tokens throughout. The theme follows the host. Make the layout usable at 320px and keep wide content scoped to its own scrolling container.

```html
<ui-button id="save"><button type="button">Save</button></ui-button>
<script>
  document.querySelector("#save").addEventListener("action", (event) => {
    event.detail.waitUntil(saveChanges());
  });
</script>
```

For a form submission, a labeled native input and submit button provide keyboard behavior. Display an empty state that tells the user their next action. Use an accessible status message for errors and completed actions. Test the layout and controls with the three screenshots from `bottega_app_check`.
