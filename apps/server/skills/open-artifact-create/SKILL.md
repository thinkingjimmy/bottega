---
name: open-artifact-create
description: Create or edit the Open Artifact type selected in the conversation.
---

# Create an artifact

<!--
[INPUT]: The user's request and the selected type URL supplied by the host.
[OUTPUT]: Instructions for reading, creating, checking, and opening that artifact type.
[POS]: Shared composer skill template for artifact creation other than Design options.
[PROTOCOL]: Update this header when making changes.
-->

Use the selected type `{{typeUrl}}` when the user asks for an artifact.

1. Call `bottega_open_artifact` with `action: "quickstart"` and `type_url: "{{typeUrl}}"`. Read the type's instructions before making changes.
2. For a new artifact call the same tool with `action: "publish"`, `type_url: "{{typeUrl}}"`, and a short title. For edits use the existing artifact URL. Follow the returned instructions to write the files or update structured content for that type.
3. Check the result as the type's instructions direct. Call `bottega_open_artifact` with `action: "open"` and the returned or existing URL so the result is available in this conversation.
