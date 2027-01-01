# Changelog

[Documentation](../README.md) · [Chinese (Simplified)](./README.zh-CN.md)

This file records product milestones, not internal implementation iterations. Dates describe when each capability reached its first coherent product form.

## 2027-01-01 — v0.2.13

- In standalone Apps, open links and pinned pages beside the page you are reading.
- In Multi-column, the Running menu beside Closed brings background conversations back into view.
- Narrow conversation cards now leave more room for messages and drafts.
- Images in saved reading history stay sharper when you are offline.
- On your phone, choose default models, set the folder for new projects and manage worktree cleanup in Settings.
- In Settings → Diffs, choose a color scheme, ignore whitespace changes or start with files collapsed.
- Stop a conversation’s development server from the terminal menu on your phone.
- On iOS and Android, accounts without email codes can now sign in with a password.
- Before sharing with AI on your phone, review which services will receive your data. You can withdraw permission in Settings → About.

## 2026-12-30 — v0.2.12

- Ask about Base tables on another connected computer.
- In Space, select rows from an App’s table and attach them to a conversation.
- Review the source, fields and filters, then let the project use the data for one answer or on an ongoing basis.
- Open the filtered table from a link in the answer to see which rows it used.
- Review and approve each batch of new rows or edits before Bottega saves it.
- On your phone, swipe left from the right edge of a conversation, slide up or down to preview your messages and release to jump to one.
- After a jump, tap Back to previous position within seven seconds to pick up where you left off.
- On iPhone, the time picker stays open when you swipe back and release on Snooze.
- On desktop and web, an App linked to one project opens it directly, and you can search when several are linked.
- In Multi-column, use the tabs above the cards to switch between conversations in a group.
- With Bottega’s X reader 1.2.0 on desktop, you can allow your reading history to include profile pictures and media previews.
- If a computer keeps disconnecting while you use a proxy, the desktop app offers proxy rules you can copy.
- On the website, follow a project from the first idea to a hiking app that works offline.

## 2026-12-29 — v0.2.11

- On desktop, install an App that uses project files once and choose which projects it can access.
- Review which files the App wants to read or change and choose whether to allow viewing only.
- Unlink a project at any time and keep its files and saved drafts.
- To install Bottega’s X reader on desktop, paste its GitHub repository or release link into Apps → Install from link.
- On your phone, swipe back from a conversation toward Home, then slide your finger down to Snooze or Settle and release.
- Swipe straight back to return Home without changing the conversation.
- The mobile conversation list now has more room, with Usage available in Settings.
- In Multi-column, you can close a conversation card without marking the conversation as settled.
- Use the Closed menu to reopen conversations, tools and previews.
- Editing a queued message keeps the terminal output, review comments and preview annotations you added.
- On desktop and web, the view stays in place when you send a message in a long conversation.
- On desktop and web, Find now searches every page of a PDF opened from chat.
- Bottega Connect reconnects trusted devices when remote control resumes, without an app restart.
- After you dismiss a new sign-in alert, it stays dismissed when you reopen Bottega.
- Opening Software updates on desktop checks for a newer version even if you’ve already downloaded an update.

## 2026-12-27 — v0.2.10

- In supported conversations on desktop and web, select part of a reply and choose Ask to see an explanation next to it.
- Keep asking questions there, move the discussion to a side chat or bring the answer back to the main conversation.
- Open Templates in Space on desktop or web to browse official Open Artifact templates and install one on the computer you choose.
- When creating something in Space on mobile, choose a template already installed on the connected computer.
- Install Bottega’s X reader from its official link on desktop and choose whether to keep a history of posts you read in your home feed.
- On web and mobile, you can view your saved reading history in Space.
- When you switch networks, Bottega Connect keeps your drafts and running tasks on the same computer.
- If an agent loses access to another computer, Connect shows whether to retry the connection or renew permission.
  ![Connect offers Retry connection for an unresponsive computer and Authorize again for one with expired access.](/changelog/v0.2.10/connect-actions.png)
- If you open the desktop app offline, Connect signs back in when the network returns.
- Under Appearance, choose which details each conversation shows in the sidebar and save separate layouts for project folders and the inbox.
- On mobile, collapse Pinned to make room for other conversations while keeping the count visible.
- On desktop, open All environments in the sidebar’s project picker to filter by computer while keeping the project list in view.
  ![A submenu lists Laptop and Studio beside the project picker.](/changelog/v0.2.10/project-filter.png)
- On desktop, search for a destination project and press Enter to move a conversation while leaving its files in place.
- In Multi-column, hover over a conversation or minimized tool in the top bar to preview it.
- When editing a group, you can browse icons, emoji and monograms before choosing a new icon.
- You can now select GitHub Copilot as a built-in provider.
- Connect your Bitbucket Data Center server in source control settings.
- On mobile, update multiple providers at once and choose which models appear in the picker and in what order.
- On desktop, use Apply to all to copy a model choice to every computer that supports it.
- On Windows and Linux desktops with a system tray, enable Keep running in tray in Labs to keep agents and remote connections active after closing the window.
- Links to pull request artifacts now open the Artifacts tab directly.
- You can reopen conversations that previously failed to load after a run produced a large amount of output.

## 2026-12-25 — v0.2.9

- On desktop, enable Thread groups and Multi-column in Labs, then drag a conversation from the sidebar onto another to group them.
- Drag a column by its header to change the order, or drag a conversation back to the sidebar to remove it from the group.
- On mobile, use the group menu to pin, snooze or wake all its conversations at once.
- In the mobile Snooze menu, tap a time to set a reminder or tap the envelope beside it to add a note for that time.
- A document link in a saved reply still works after you restart Bottega and takes you to the document’s tab if it’s already open.
  ![The two links in a reply carry the same document icon as the Pilot notes card below them.](/changelog/v0.2.9/document-links.png)
- On desktop, documents on another computer open faster from Space over Bottega Connect.
- On iOS and Android, recently used documents reopen faster from Space, pinned items and chat.
- On iPhone, retrying a preview after a connection error keeps you on the same document.
- On desktop, open a file link in chat and press Cmd+F or Ctrl+F to search inside the preview.
- Right-click a file in the desktop app and choose Copy file to paste it into another app.
- On mobile, press and hold a file link in chat and choose Open diff to see the latest changes made in that conversation.
- When you change the model for a scheduled task and save it, the linked conversation uses the new model too.
- In the desktop model picker, provider icons stay in place as you switch between them.
  ![The selection moves between fixed icons as the provider name and model list change.](/changelog/v0.2.9/model-picker-tabs.gif)
- On mobile, open Settings → Providers to add and manage providers across connected computers.
- In Settings → Tools on mobile, edit an MCP server for a single project or add it to another computer.
- Type /secret in the message box to add a reference to a key or password without pasting its value into chat.
- In desktop notification settings, choose to get alerts only for questions, approvals and failures.
- The built-in browser now shows each tab’s loading progress inside the address bar.
- On mobile, turn on Suggest next prompt in Settings → Threads to see suggestions for your next message.
- With a keyboard connected to your mobile device, hold Cmd or Ctrl to see the number shortcuts for switching conversations.
- On iPhone and iPad, sending a message leaves out gray text suggestions you haven’t accepted.
- On Android, tapping a notification while Bottega starts now opens the right conversation.
- On Linux with Wayland, the welcome screen fits a tiled window and keeps the setup buttons within reach.

## 2026-12-25 — v0.2.8

- Use an action card in a reply to send a suggested follow-up in the current conversation or another one without copying the text.
- When a card suggests starting a new conversation, you can edit the message and choose the model and permissions before you start.
- In Space, open a project to see what you’ve made across computers or filter the view by device.
- When a snoozed conversation returns and you reply, your postcard stays above your message with a Received stamp.
  ![A blue Received stamp replaces the Got it button as the reply appears below the postcard.](/changelog/v0.2.8/postcard.gif)
- When you view grouped conversations side by side, each column has its own details button and keyboard shortcuts act on the selected conversation.
- In Thread details, check when a scheduled task runs next and use its ⋯ menu to run, pause or resume it.
- In wide Markdown tables, a narrow first column stays in view as you scroll sideways.
- Search matches in a conversation stay highlighted as you scroll.
- Bottega recognizes HEIC photos as images even when another app labels them as generic files.
- You can choose Claude Opus 5.6 and Sonnet 5.6 if your account has access.
- On mobile, pull down on Chats to preview pinned items before opening the full list.
- On iPhone and iPad, paste files copied from other apps directly into the message box.
- On iPad, opening the side panel in different conversations no longer causes the app to close unexpectedly.
- When you switch computers in Connect, your choice appears immediately and you can still control the first computer until the second takes over.
- Agents keep working if the desktop app’s graphics process crashes repeatedly.
- A failed background check for desktop updates no longer adds a red badge to the update button.
- Before installing a downloaded update, the desktop app checks for a newer version and asks you to confirm again if it finds one.

## 2026-12-23 — v0.2.7

- If the desktop app wouldn’t start after you updated from 0.2.5 to 0.2.6, install 0.2.7 to open your projects again.
- When you move a document’s folder, you can keep editing your other open documents without interruption.

## 2026-12-23 — v0.2.6

- Choose Move to another computer in the project menu to transfer files, Base tables, published Apps and documents to another computer on your account.
- Before you confirm a move, check what will stay on the original computer, including read-only copies of past conversations.
- After a move, pinned shortcuts on your phone can find the same App or Base table when you connect directly to the new computer.
- When you snooze a conversation, choose Write to your future self to leave a postcard that appears below the last message when the conversation returns.
- Tap a stack of images in a message to spread them out in the order they were attached, then tap again to fold them back up.
  ![Three route screenshots unfold in the same order on desktop and iOS.](/changelog/v0.2.6/image-stack.gif)
- With Thread groups and Multi-column enabled in Labs, you can follow several conversations in a group side by side.
- On mobile, switch to another conversation in the same group without returning to the sidebar.
- In the desktop model picker, use the icons across the top to switch providers or open More providers to see the rest.
- In Space, organize documents and Base tables in nested folders within each project.
- Set a default design system for a folder so new designs and slides inherit its styles.
- Start a new conversation in the same project and ask Bottega to find and edit an existing document or slide deck.
- In Base, preview image and video attachments directly in a table and open them full screen.
- Use the Project file field in Base to link to the original file and open it from a row without uploading a copy.
- When you switch between conversations that use the same App or Base table in a project, the side panel keeps it open.
- External links in an HTML file preview now open in Bottega’s built-in browser.
- In Connect, use Remote control to stop other devices from using a computer while keeping it signed in.
- If you reach your plan’s computer limit, you can switch remote control from another computer to the one you’re using.
- Open Limits under Usage to compare five-hour and weekly allowances side by side, with the reset time above each bar.
  ![Each model has a five-hour bar on the left and a weekly bar on the right, with reset times above.](/changelog/v0.2.6/usage-limits.png)
- In Breakdown, sort models by cost or tokens and select one to see its usage over time.
- The desktop app retries a failed background update check before showing a warning.

## 2026-12-20 — v0.2.5

- Type /fork to try another approach in a new conversation that starts from the latest reply.
- Type : in the message box and choose a local skill to insert its instructions into your draft.
- Before sharing your screen, turn on Broadcast mode in Labs to mask details such as email addresses and device approval codes.
- On desktop, review API keys detected in pasted text and replace them with saved references before sending.
- When Wi-Fi falters, Bottega keeps the current connection to a remote computer until a new route is ready.
- If a computer is overloaded, you can move an idle conversation that uses a lot of resources to another computer.
- Filter the desktop sidebar by computer to see just its projects and conversations.
- Pinned items now scroll with your conversations while the Apps button stays in place.
- Turn on Shared panel width to keep the right panel the same size across conversations in the single-column layout.
- In a split view, the design editor now keeps page controls and preview controls in separate groups when there’s room.
  ![Page and view controls sit on the left of the design canvas, with preview, settings and zoom on the right.](/changelog/v0.2.5/design-toolbar.png)
- In Files, right-click a file and choose Open in new tab to keep it open while browsing.
- Click the background task bar above the message box to see details right there in the conversation.
- On desktop and mobile, open the Artifacts tab of a GitHub pull request to see files from its workflow runs.
- If a reply mentions the same pull request several times, its card appears only once, at the end of the reply.
- On mobile, choose Take Photo or Video and hold the shutter to attach a video with sound.
- Tap a conversation title on mobile to pin or unpin the conversation.
- In Track on mobile, tap either heading above the filters to switch between pull requests and issues.
  ![Pull requests is underlined beside Issues, with search on the right and filters below.](/changelog/v0.2.5/track.png)

## 2026-12-18 — v0.2.4

- On desktop and mobile, expand a pull request card in chat to see which checks passed, read unresolved review comments and merge when ready.
  ![Collapsed and expanded pull request cards show passing checks, two unresolved reviews and the available merge actions.](/changelog/v0.2.4/chat-pr.png)
- In the desktop Multi-column layout, drag the gap between columns to resize them or double-click it to reset their widths.
- When you open, minimize or close a card, the other columns now smoothly resize to fill the space.
  ![The conversation narrows as Files and Diff open beside it, then widens again as those cards close.](/changelog/v0.2.4/multi-column.webp)
- With three or more columns open, use the ⋯ menu on a card to find Minimize and Close.
- In Multi-column, open the Base table menu to choose Add to sidebar or Open in new window.
- File paths, diff controls and the browser address bar now line up across adjacent cards.
- In the desktop sidebar, a small pin on the project icon marks each pinned conversation.
- Hover over a conversation marked Woke and click the crossed-out alarm clock to dismiss the reminder.
- During initial setup, Bottega now detects more command-line tools installed on your computer, including OpenCode and Kiro CLI.
- New workspaces start with the Minimal sidebar layout, which shows one conversation per line.
- Follow-up prompt suggestions and in-app notifications are now on by default.
- By default, Bottega keeps conversations with open pull requests active even if you haven’t used them in a while.
- On new installations, deleting a conversation also removes its unused Git worktree by default if it has no local changes.
- If you haven’t picked a language in the mobile app, Bottega uses your device language when it’s supported.
- On iPhone and iPad, the header stays steady when you pull down on the chat list to open Pinned.

## 2026-12-17 — v0.2.3

- On desktop, choose Multi-column in Settings → Labs → Workspace layout to view your main conversation, a side chat and a preview together.
- Open a pinned Base table on desktop to start or resume a conversation about it in the right panel.
  ![Ledger is pinned in the sidebar, with its Base table in the middle and a new conversation on the right.](/changelog/v0.2.3/base-chat.webp)
- Hover over a pinned conversation in the desktop sidebar to reveal the Unpin thread button.
- In desktop settings, the Bottega Connect device count now includes connected phones and tablets.
- On desktop, the menus for conversations and drafts now use your selected language.
- When you return to Space on desktop, thumbnails reappear without reloading the whole gallery.
- In Software updates, confirm or cancel a desktop or server upgrade directly in its row.
- On mobile, open Space from the bottom bar and switch between pull requests and issues in Track.
- Pull down from the top of the mobile chat list to open pinned Base tables, apps and creations.
- On iPad and on foldable phones with the screen open, browse Space on the left while editing a table or document on the right.
- On mobile, tap the side chat title above the message box to reopen it, or tap the count to choose from several chats.
- On iPad, the filters in All models are now next to search.
- In mobile web previews, the Back button appears only when there’s a previous page to visit.

## 2026-12-16 — v0.2.2

- On mobile, open Space from Apps to search for Base tables and creations across projects.
- Tap + in Space on mobile, then press and hold a format such as a document or slide deck to start it in chat.
- If the original conversation has ended or been archived, tap Ask agent in a mobile Space preview to reopen it or start a new one.
- In Space on desktop and mobile, slide previews now show the whole slide and spreadsheet previews start at the top left.
  ![The Space gallery shows eight previews, including a full slide, a spreadsheet and a whiteboard, with a title below each preview.](/changelog/v0.2.2/space.webp)
- In chat, select Design to map out a user flow or compare three versions of a screen side by side.
- If your project has a DESIGN.md file, Design uses it by default, and you can switch to any of six built-in styles.
- Choose UI review in chat to capture a walkthrough of your app and explore the screenshots offline.
- In Settings → Voice, turn on Send voice notes directly to send recordings to models that accept audio and transcripts to other models.
- On desktop, press Ctrl+Tab to return to your previous conversation or keep holding Ctrl to see recent conversations.
- In Settings → Chat, choose to reopen conversations at your last message with the reply just below it.
- On desktop, choose Edit group to give a conversation group a colored icon, emoji, or monogram.
- On desktop, sort a conversation’s pull requests to see which are ready to merge or need your attention.
- In Settings → Providers → Advanced on desktop, turn on automatic updates for provider command-line tools while agents are idle.
- On iPhone, long conversation titles now use more of the header and leave room for the action buttons.

## 2026-12-14 — v0.2.1

- If Bottega Connect signs you out, sign back in without unlinking your computer.
  ![Bottega Connect shows separate Sign in and Disconnect computer buttons and explains which connections still work.](/changelog/v0.2.1/connect.png)
- On desktop, reopen an earlier side chat from the conversation’s right panel.
- In Settings → Archive on desktop, search past conversations by title, project, or environment.
- On desktop, copy a direct link to a conversation from its menu.
- In Thread details on desktop, hover over a provider’s usage bar to see how much of your allowance remains and when it resets.
- Turn off Resize image attachments in Settings → Chat to keep the original dimensions of images up to 10 MB.
- If you run Bottega from an extracted AppImage on Linux, the sidebar now tells you when to download an update.
- In Settings → Appearance on mobile, choose the actions for a full swipe and the second button on a conversation.
- On mobile, tap a group heading in the conversation list to collapse or expand the group.
- Search a Base table from its header on mobile, then open a record and return to the same place in your results.
- On mobile, filter Usage by environment and provider to compare costs or token counts over a time range.
- On iPhone and in narrow iPad windows, tapping Chats now takes you back to the conversation list.

## 2026-12-13 — v0.2.0

- Choose Link and move to continue a conversation on another computer signed in to the same Bottega Connect account.
- In Bottega Connect, choose what agents on each computer can do on the other, and revoke access at any time.
  ![The two computers have separate permissions, with supervision in one direction and automatic approval of edits in the other.](/changelog/v0.2.0/handoff.png)
- Space now shows previews of your saved work so you can spot the right file at a glance.
- Open New in Space to choose from nine formats, then confirm the name and project before creating anything.
- On desktop and mobile, move queued messages up or down to choose which one runs next.
- Select lines in a file preview to quote them or add a comment in chat.
- Drag a conversation onto a project folder in the sidebar and confirm the move.
- On desktop and mobile, paste a pull request URL into the pull request search box to open it directly.
- Before merging a pull request in thread details, check the target branch and see if the merge will leave out any local changes.
- Search the built-in terminal with Cmd+F on macOS or Ctrl+Shift+F on Windows and Linux.
- On slow connections, Bottega gives older messages more time to load and lets you retry if loading fails.
- After restarting the mobile app, long-press the rightmost icon in the bottom bar to find pinned Base tables while your computer reconnects.

## 2026-12-12 — v0.1.9

- On desktop, open Space from Apps to search Base tables and Open Artifacts across projects, then filter by project, type, or when you last opened them.
  ![Space shows tiles for creating new work above the gallery, with the Sort & filter menu open.](/changelog/v0.1.9/space.webp)
- In Space, choose a tile to start with a blank table, document, or slide deck.
- In Space, open a table or artifact’s ⋯ menu to rename it or add it to the sidebar.
- When an artifact’s conversation has ended, choose Ask Agent in Space to reopen that chat or start a new one beside the artifact.
- On desktop and mobile, open a conversation’s panel to go straight to its artifacts, Base tables, subagents, and running devices.
- At the top of a conversation’s menu on desktop, you can now pin it, mark it as unread, or settle it.
- Ask your agent to import a Motion source ZIP from your computer, then edit the animation on the timeline.
- On desktop and mobile web, the stash button moves out of the way as you type so your draft can use the full width of the composer.
- Bottega Connect reconnects to your computers faster when you reopen the mobile app.
- Remote previews of Open Artifacts and local websites no longer stall for several minutes when a session expires.

## 2026-12-10 — v0.1.8

- In a Base table, select a column summary to see the earliest date, the most common option, or the percentage of checked boxes.
- Turn on Thread groups in Settings → Labs on each computer to group related conversations across projects and computers in the sidebar.
- In the desktop app, enable Thread pop-out windows in Settings → Labs, then use a conversation’s menu to open it in its own window.
- Open Subagents in the desktop side panel to see which agents are working and read one of their conversations beside the main chat.
- In desktop thread details, choose a repository to see its branch, its changes, and any pull request for the current branch.
- In an Open Artifact document, slide deck, or spreadsheet, use the comment button in the top toolbar to read all comments in one panel.
  ![The comments button above a spreadsheet opens a panel where you can add a comment or pin one to a spot.](/changelog/v0.1.8/sheet-comments.png)
- On a tablet or unfolded phone, move an on-device Open Artifact preview between the side panel and full screen without reloading the editor.
- On a tablet or unfolded phone with room for a side panel, open a pull request from a chat to review it alongside the conversation.
- The update button in the desktop sidebar shows update progress by computer and lets you retry a failed update.

## 2026-12-09 — v0.1.7

- In a Base table on your phone, use the bottom toolbar to add a row, filter records, or choose which fields to show.
- Tap an Open Artifact card in a reply to open its editor on your phone when on-device preview is available.
- On a narrow Design canvas, open the toolbar’s ⋯ menu to choose tools such as Rectangle, Oval, and Arrow.
  ![The compact Design toolbar with the ⋯ menu open, showing Rectangle, Oval, Arrow, and Line.](/changelog/v0.1.7/design-tools.png)
- Press and hold either middle tab on the mobile home bar to replace it with a pinned app or Base table.
- From Home or Settings on your phone, search for a setting, a conversation title, or text in a message.
- The mobile conversation list shows which computers are offline and when your chats are syncing.
- The desktop thread details panel remembers which sections you expand or collapse, including Code, Tasks, and Usage.
- In Settings → Devices → Device sources, choose a custom Android emulator folder in a supported computer’s row if your connection can read files on that computer.

## 2026-12-09 — v0.1.6

- Install and sign in to Claude Code, Codex, or Antigravity from a desktop chat while your draft stays in place.
- On your phone, type `@` to find a file or `/` to browse commands, then tap the arrows in the menu to see the full list.
  ![The mobile commands menu shows recent commands, categories, and an expand button in the upper right.](/changelog/v0.1.6/mobile-commands.png)
- Stash a prompt on one computer and restore it with its attachments on another connected computer.
- After an agent records something in Base, open the table or its saved view directly from the reply.
- At the bottom of the desktop sidebar, select an agent’s usage ring to see its remaining quota and when it resets.
- Set up Read aloud in the voice settings, then select the speaker below a reply to listen to it.
- On iPhone and Android, choose Open on this device from the menu of an Open Artifact tab to open its editor on your phone.
- On a foldable phone, preview a webpage alongside your chat and keep the same page open when you fold the screen.

## 2026-12-07 — v0.1.5

- Open an image or file in chat and select Add to chat to attach it to your next message.
  ![A PDF preview with the Add to chat button beside Download in the upper right.](/changelog/v0.1.5/add-to-chat.png)
- If you pick a suggested answer to an agent’s question, the text and images from your own answer stay in the chat draft.
- Turn on MCP gateway in Settings → Labs, then open Tools to add MCP servers or import ones your agents already use.
- On Android, the bottom bar lets you switch between Chats and Settings or start a new chat with the plus button.
- On iPhone, tap Save in a generated video’s preview to save it to Photos.
- During setup, your phone shows when it is looking for your computer and lets you retry if the connection fails.

## 2026-12-06 — v0.1.4

- On desktop, turn on Top tab bar in Settings → Labs to move your conversations above the workspace and give your preview more room.
  ![Conversation tabs above the workspace, with Settings sidebar polish selected.](/changelog/v0.1.4/top-tab-bar.png)
- Sign in to the same Bottega account on your phone and computer to connect them automatically.
- On your phone, open Appearance to group conversations by project or put the inbox first.
- On iPhone, open the model picker to switch to a favorite, search all models, or check how much context the conversation has used.
- Open the iOS and Android simulators side by side to compare your app on both platforms.
- When you leave a pull request and return, your unsent comment is still there.

## 2026-12-05 — v0.1.3

- In chat, hover over a permission level to see what the agent can do before you select it.
  ![The chat permission slider previews Supervised mode, which asks before running commands or changing files.](/changelog/v0.1.3/permission-slider.webp)
- In Settings, open an agent provider to see the next step for installation or sign-in.
- In Usage → Limits, you can give Bottega access to an agent’s usage and still see the quotas already available.
- When the project switches Git branches, the chat shows the current branch and lets you stay on it or switch back.
- In Sharing & access, connect to another computer on the same account.
- Scroll to the end of one chat without losing your place in another.

## 2026-12-04 — v0.1.2

- In chat, type `@` to find files, threads, skills, or models. Type `/` for commands. Both menus remember recent choices on this device.
  ![The chat composer with the @ menu open, listing files, skills, and models.](/changelog/v0.1.2/composer-menu.png)
- In Settings → Projects, import projects and conversations from enabled agents (Codex, Claude Code, or Pi). If part of the import fails, retry in the same window.
- Select text in a proposed plan to quote it in your reply. On desktop and web, you can also mark up an image attachment with arrows and text.
  ![The image annotation editor with a red arrow and a text label on an attachment.](/changelog/v0.1.2/image-annotation.png)
- Sharing & access shows the account linked to your computer. Each paired phone appears only once, even after it reconnects.

## 2026-11-29 — v0.1.1

The first version of Bottega.
