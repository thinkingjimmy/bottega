---
name: design-options
description: Present three interface options on a Design canvas before implementing the request.
---

# Design options

<!--
[INPUT]: The user's brief and the Open Artifact Design tools.
[OUTPUT]: Instructions for presenting three options and waiting for a choice.
[POS]: Built-in skill for the Design entry in the chat composer.
[PROTOCOL]: Update this header when making changes.
-->

Create exactly three distinct design options that address the user's brief. Put them side by side as three named artboards in one Open Artifact Design canvas. Use differences in layout or interaction that help the user make a choice.

1. Call `bottega_open_artifact` with `action: "publish"`, `type_url: "open-artifact://type/design"`, and a brief title. Read the returned Design instructions and use the returned artifact URL.
2. Write `project/canvas.json` and one complete `.dc.html` file for each option under the returned root, or publish those files with the same tool. Put a short, distinct option name on each artboard.
3. Call `bottega_open_artifact` with `action: "call"`, the artifact URL, and `name: "check"`. Fix any errors, then call it with `action: "open"` and that URL.
4. Tell the user to select an option on the canvas, write a comment, and enable Send to Agent. End your turn and wait for the choice before implementing. When the feedback arrives, follow it and use `bottega_open_artifact_comments` to reply to any comment thread that needs an answer.
