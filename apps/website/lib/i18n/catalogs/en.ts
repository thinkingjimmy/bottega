/**
 * [INPUT]: Has no runtime dependencies
 * [OUTPUT]: Exports the complete English website copy baseline, including interactive design comparisons
 * [POS]: Canonical catalog whose structure defines every translated catalog
 * [PROTOCOL]: Update this header when making changes.
 */

export const en = {
  meta: {
    siteTitle: "Bottega — AI Agent Workspace",
    siteDescription:
      "Run Codex, Claude Code, Kimi Code, and OpenCode in one desktop workspace. Keep your own subscriptions, build apps, and keep all your data local.",
    socialImageAlt: "Bottega, a desktop workspace for Codex, Claude Code, Kimi Code, and OpenCode",
  },
  language: {
    label: "Language",
    selected: "Selected",
  },
  theme: {
    toggle: "Theme is {current}. Switch to {next}.",
    auto: "System ({system})",
    light: "light",
    dark: "dark",
  },
  nav: {
    menu: "Site menu",
    features: "Features",
    pricing: "Pricing",
    designNotes: "Design Details",
    designNotesCopy: "A closer look at the controls you use every day.",
    compare: "How does Bottega compare?",
    artwork: {
      ask: "Ask anything",
      effort: "Effort",
      high: "High",
      speed: "Speed",
      fast: "Fast",
    },
    blog: "Blog",
    changelog: "Changelog",
  },
  designNotes: {
    metaDescription:
      "Compare Bottega with T3 Code on model selection, prompt stash, and images, and with Codex on finding past messages in long threads.",
    introduction: "Side-by-side looks at the choices behind how Bottega feels to use.",
    hero: {
      line1Before: "Everyday",
      line1After: "details",
      line2Before: "crafted",
      line2After: "to feel right",
      sliderLabel: "Cycle reasoning effort level",
      coversLabel: "Fan or stack the two covers",
      filterLabel: "Filter design details by area",
      scrollLeft: "Show previous categories",
      scrollRight: "Show more categories",
      cards: {
        effort: "Reasoning effort",
        high: "High",
        shortQuestion: "Which cover?",
        shortFollowup: "Top-left title",
      },
    },
    categories: {
      all: "All",
      composer: "Composer & controls",
      reading: "Threads & reading",
    },
    modelPicker: {
      title: "Three settings, one column",
      rationale:
        "In T3 Code, I look right to set reasoning effort, then back to the left to choose a speed. In Bottega, I put the model, effort, and speed in one column so I can go straight down the list.",
      motion:
        "The slider changes color as I adjust reasoning effort. When I choose Fast, streaks of light cross the slider. On Ultrafast, they speed up.",
      description:
        "The white line traces a zigzag in T3 Code. In Bottega, it runs straight down from provider to model, reasoning effort, and speed.",
    },
    promptStash: {
      title: "Keep the stash button inside the composer",
      intro:
        "I really like prompt stash. When I am halfway through a prompt and want to ask something else first, pressing ⌘S (Ctrl+S on Windows and Linux) sets the draft aside and clears the box. Later, I click Stash or press ⌘S in an empty composer to bring it back.",
      rationale:
        "Still, I did not think T3 Code’s layout was good enough: the tab sticking out above the composer feels too loud and gets in the way. Looking at data ownership, stashed prompts belong to the composer itself, so I moved the Stash button inside the input box. To keep it even quieter, the button disappears as soon as I start typing.",
      caption:
        "Open Stash or type in both boxes to compare. T3 Code leaves the tab perched on top; Bottega keeps it inside and hides it the moment you type. Press ⌘S (Ctrl+S on Windows and Linux) to stash what you typed.",
      demo: {
        placeholder: "Ask anything…",
        t3InputLabel: "T3 Code composer",
        bottegaInputLabel: "Bottega composer",
        stash: "Stash",
        openStash: "Stashed prompts: {count}. Open stash.",
        closeStash: "Close stash",
        stashedPrompts: "Stashed prompts",
        restorePrompt: "Restore stashed prompt: {prompt}",
        deletePrompt: "Delete stashed prompt",
        sendPrompt: "Send",
        reset: "Reset",
        justNow: "just now",
        samples: [
          {
            text: "Draft the changelog for this week’s shortcut and composer updates",
            time: "3m ago",
          },
          {
            text: "Check whether the mobile footer squeezes controls on narrow screens",
            time: "18m ago",
          },
        ],
      },
    },
    imageStack: {
      title: "Two images in one message",
      rationale:
        "T3 Code shows both covers side by side, cutting off part of the compass. I stacked them in Bottega so the whole first cover sits just above my question.",
      caption:
        "Try the first cover. T3 Code opens a preview. Bottega opens the stack so you can choose which cover to preview.",
      demo: {
        question: "Which cover fits this post better?",
        tools: "Drawing tools and a compass",
        paper: "Paper, a brush, and an ink pot",
        expand: "Expand 2",
        collapse: "Collapse",
        expandImages: "Expand 2 images",
        collapseImages: "Collapse images",
        preview: "Preview “{image}”",
        close: "Close preview",
        previous: "Previous image",
        next: "Next image",
      },
    },
    threadDirectory: {
      title: "Eight days in, how do I find Wednesday’s question?",
      rationale:
        "I remember picking a cover on Wednesday. I don’t remember which turn it was. In Codex, each turn adds a mark to the index. In Bottega, each past day gets one mark, and today’s questions still get one each.",
      caption:
        "Hover over a mark to preview a question, then click the question to jump back to it.",
      touchCaption: "Tap a mark to preview, then tap a question to jump back to it.",
      demo: {
        marks: "{count} marks",
        turns: "{count} turns",
        today: "Today",
        back: "Back to index",
      },
      messages: {
        illustrate: [
          "Draw two covers for the post",
          "One shows a compass and a ruler. The other shows paper and a brush.",
        ],
        background: [
          "Use an ivory background",
          "Both illustrations now have a warm white background.",
        ],
        compass: [
          "Move the compass a bit left",
          "I moved it toward the center to leave more room on the right.",
        ],
        simplify: ["Simplify the second one", "I kept just the paper, brush, and ink pot."],
        landscape: ["Export both in landscape", "I exported both at 16∶9."],
        compare: [
          "Put the two covers side by side",
          "The drawing tools are on the left, the paper and brush on the right.",
        ],
        thumbnail: [
          "Which works as a thumbnail?",
          "The second. The white paper stands out against the black desk.",
        ],
        coverAnswer: "The first. The compass and ruler make me think of building things by hand.",
        title: ["Try the title at the top left", "There’s room for one line of text there."],
        choice: [
          "Use the first, without text",
          "I kept the compass and ruler and moved the title outside the image.",
        ],
        mobile: [
          "Show me the mobile view again",
          "The whole cover fits, and the title stays on one line.",
        ],
        share: [
          "Use it for the link preview too",
          "The link preview now uses the same cover as the post.",
        ],
        publish: [
          "Add the post to the homepage",
          "It’s first on the homepage, with the cover we picked on Wednesday.",
        ],
      },
    },
    controls: {
      play: "Play the comparison",
      pause: "Pause the comparison",
      resume: "Resume the comparison",
      replay: "Replay",
    },
    teaser: {
      topic: "Desktop · Model picker",
      title: "Why did I turn three columns into one?",
      description:
        "See how I arranged the model list, reasoning effort, and speed in Bottega and compare it with T3 Code.",
      link: "Explore Design Details",
    },
  },
  download: {
    short: "Download",
    viewRelease: "View release",
    releaseNotes: "Release notes & installation",
    action: {
      mac: "Download for macOS",
      windows: "Download for Windows",
      linux: "Download for Linux",
    },
    menuLabel: "Choose a platform",
    platforms: {
      mac: "Mac — Apple Silicon",
      windows: "Windows — x64",
      linux: "Linux — AppImage",
    },
  },
  downloadSection: {
    title: "Start with the Agents you already use.",
    description:
      "Free to download for Apple silicon Mac. Keep your own subscriptions, local files, and zero telemetry.",
    note: "MIT Core · Apple silicon Mac · Zero telemetry",
    github: "View on GitHub",
  },
  footer: {
    navigation: "Footer navigation",
    tagline: "One local workspace for your AI Agents, data, and visual editors.",
    contact: "Support",
    groups: {
      product: "Product",
      compare: "Compare",
      resources: "Resources",
    },
    links: {
      pricing: "Pricing",
      compare: "All comparisons",
      blog: "Blog",
      designNotes: "Design Details",
      changelog: "Changelog",
      privacy: "Privacy",
      terms: "Terms",
      thanks: "Special Thanks",
      github: "GitHub",
      issues: "Issues",
      download: "Download",
    },
  },
  common: {
    readMore: "Read More",
  },
  home: {
    hero: {
      title: ["You don’t need to code", "to build great products."],
      codeWord: "code",
      line2Split: ["to build", "great products."],
      description:
        "Use the AI Agents you already subscribe to. You focus on real screens and experience; AI writes the code.",
      designDetailsCta: "Explore Design Details",
      codeWidgetLabel: "Toggle code editor card between syntax tags and terminal output",
      duoWidgetLabel: "Switch preview between All-in-one desktop and Anywhere mobile",
      phoneTime: "9:36",
      chatChip: "Anywhere",
      artifactChip: "All-in-one",
    },
    workflow: {
      title: ["Plan it, design it, verify it.", "All in one place."],
      highlightPhrase: "one place.",
      vesselWidgetLabel: "Glide to next workflow stage",
      lede: "No more switching between docs, design tools, simulators, issues, and PRs. Your specs, screens, captures, code reviews, and data all live in one place, so your AI keeps the full picture and never loses context.",
      featureCta: "Explore All-in-one",
      showcase: {
        ariaLabel: "Six product development stages",
        steps: {
          docs: {
            title: "Write product specs",
            description:
              "Draft requirements and field rules beside your Chat. Highlight any line to revise; every doc stays in the project for AI to read next.",
            chatTitle: "v1.2 Offline Spec",
            ask: "Pull last week’s pilot notes and write a product spec for offline trail downloads, including fallback rules and field limits.",
            trace1: "Read Project Base backlog (3 pilot notes)",
            trace2: "Wrote Weekend Atlas v1.2 Product Spec",
            artifact: "v1.2 Product Spec",
            reply:
              "Drafted the spec with offline fallback rules and storage limits in a table. Ready for design whenever you are.",
          },
          canvas: {
            title: "Design UI & flows",
            description:
              "AI reads your spec and lays out key screens on Canvas. Click anywhere on a screen to leave notes before writing code.",
            chatTitle: "Design mobile app",
            ask: "Follow the v1.2 spec and lay out Explore, Trail, and Saved on Canvas.",
            trace1: "Read prd-v1.2.md offline rules",
            trace2: "Generated 3 screens on Canvas",
            artifact: "Weekend Atlas · App screens",
            reply:
              "All three screens are on Canvas, with offline state built into Saved per your spec. Drop a note anywhere to adjust.",
          },
          device: {
            title: "Live device preview",
            description:
              "An iPhone simulator runs live right beside your Chat. Try interactions the moment code builds and ask AI to fix issues on the spot.",
            chatTitle: "iPhone 18 Pro preview",
            ask: "Run the three Canvas screens on iPhone 18 Pro so I can test offline saving and the bottom sheet.",
            trace1: "Read prd-v1.2.md and 3 Canvas boards",
            trace2: "Launched iPhone 18 Pro · iOS 26",
            artifact: "iPhone 18 Pro · iOS 26",
            reply:
              "Running on iPhone 18 Pro now. I also fixed the bottom sheet overlap so you can test gestures right away.",
          },
          review: {
            title: "Verify before launch",
            description:
              "Run /review-ui before shipping to walk main paths, offline retry, and empty states into an interactive light and dark review map.",
            chatTitle: "Verify Weekend Atlas",
            ask: "/review-ui Walk main paths, offline retry, and empty Saved against the spec and build a review map.",
            trace1: "Read prd-v1.2.md launch checklist",
            trace2: "Captured 5 paired light/dark iOS screens",
            artifact: "Weekend Atlas · UI Review",
            reply:
              "Verified 3 main screens and 2 edge states in light and dark mode, with unverified items clearly separated.",
          },
          data: {
            title: "Decks & shared data",
            description:
              "Keep feedback and release status in local Base tables any Agent can read, and turn them into launch decks in minutes.",
          },
          pr: {
            title: "Issues & PR reviews",
            description:
              "Start a thread straight from an Issue, track CI checks and review comments inside Chat, and merge the PR when everything passes.",
            chatTitle: "Handle #148 cellular prompt",
            ask: "Implement the 30 MB cellular confirmation prompt from Issue #148, then open a PR.",
            trace1: "Read GitHub Issue #148 rules & linked thread",
            trace2: "Pushed feat/offline-prompt and opened PR #242",
            reply: "Opened PR #242. All CI checks pass, with 2 review comments to address:",
          },
        },
        docsPanel: {
          docName: "Weekend Atlas v1.2 · Spec",
          tabLabel: "Tab 1",
          editing: "Editing",
          youAvatar: "Y",
          heading: "Offline Trail Downloads & Fallback",
          intro:
            "Hikers tap Save offline before heading out to cache contour maps, elevation charts, and trail photos. When signal drops, the detail screen shows cached data with a top Retry banner instead of a blank screen.",
          fieldsHeading: "Core field limits",
          colField: "Field",
          colType: "Type",
          colNote: "Constraint",
          row1Note: "Default cap of 5 saved trails",
          row2Note: "Prompt on cellular above 30 MB",
          checklistHeading: "Pre-launch checks",
          checks: [
            "Cached elevation and trail photos open cleanly in airplane mode.",
            "Empty Saved state shows a clear button back to Explore.",
            "Downloads over 30 MB prompt for confirmation on cellular.",
          ],
        },
        reviewPanel: {
          subtitle: "Weekend Atlas · Offline trail sign-off",
          offlineBypass: "No signal · Cached fallback",
          exploreState: "Landing · Nearby trails",
          trailState: "Detail · Save offline",
          savedState: "Saved · Offline pack",
          edgeOpen: "Open trail",
          decisionLine1: "Signal",
          decisionLine2: "online?",
          edgeOnline: "Online",
          edgeSave: "Save",
          branchesButton: "Edge states",
        },
        dataPanel: {
          baseTitle: "Project Base · Weekend Atlas Backlog",
          localDb: "Local SQLite",
          views: ["Table", "Board", "Chart", "Gallery", "Map"],
          colItem: "Spec / Feedback",
          colStatus: "Status",
          colBundle: "Bundle",
          colAgent: "Agent",
          rows: [
            { item: "Offline trail cache", status: "Verified", size: "14.2 MB" },
            { item: "30 MB cellular prompt", status: "Building", size: "32.8 MB" },
            { item: "Empty Saved guidance", status: "Verified", size: "—" },
            { item: "Offline elevation fallback", status: "Verified", size: "8.6 MB" },
            { item: "5-trail device cap", status: "Review", size: "64.0 MB" },
          ],
          summaryLeft: "12 items · 9 verified · Shared across Agents",
          summaryRight: "Total 119.6 MB",
          chartTitle: "Base · Chart view",
          chartVerified: "Verified",
          chartBuilding: "Building",
          chartPending: "Review",
          chartTrend: "7-day verified trend",
          sheetTitle: "Bundle sizing.sheet",
          sheetColA: "A Trail",
          sheetColB: "B Tiles",
          sheetColC: "C Size",
          slidesTitle: "Weekend Atlas v1.2 · Launch Deck",
          addSlide: "+ Slide",
          viewMenu: "View",
          slide1Thumb: "v1.2 offline",
          slide2Title: "Offline fallback",
          slide2Sub: "Cache & retry bar",
          slide3Title: "5-state sign-off",
          slide3Sub: "Light & dark proof",
          slideBody:
            "Trails that work offline: specs, Canvas designs, and 5 real device captures synced straight into the deck.",
          slideMetrics: ["3 main flows", "2 edge states", "0 blockers"],
        },
        prPanel: {
          filesChanged: "4 files",
          checksPassed: "All checks passed",
          unresolvedReviews: "2 unresolved reviews",
          openDetails: "Open details",
          cardAction: "Address reviews",
          squashMerge: "Squash merge",
          checkout: "Check out",
          updatedAgo: "updated 4m ago",
          tabSummary: "Summary",
          tabGuide: "Guide",
          tabCode: "Code",
          reviewersLabel: "Reviewers",
          approved: "Approved",
          labelsLabel: "Labels",
          descriptionLabel: "Description",
          description:
            "Show a confirmation dialog before caching trail packs over 30 MB on cellular. Closes {issue}.",
          commentsHeading: "Comments (2)",
          hiddenCount: "1 hidden",
          commentAgo: "3m ago",
          fixAction: "Fix",
          addToChat: "Add to chat",
          commentBody:
            "Switching from cellular back to Wi-Fi leaves the confirmation state open; reset it when the network listener fires.",
        },
      },
      stages: {
        design: {
          title: "Design",
          note: "Canvas",
          body: "Review layouts and full screen flows on a Canvas, drop visual comments, and confirm before code is written.",
        },
        preview: {
          title: "Try it live",
          note: "Device & Browser",
          body: "Run iOS, Android, and web previews right beside the Chat, and click any element to point at what to change.",
        },
        verify: {
          title: "Verify UI",
          note: "/review-ui",
          body: "Walk real user flows and edge states automatically to generate an offline zoomable journey map and honest evidence.",
        },
        docs: {
          title: "Docs & decks",
          note: "Open Artifact",
          body: "Draft docs, slide decks, and spreadsheets beside the Chat, then edit them directly yourself.",
        },
        base: {
          title: "Shared data",
          note: "Base",
          body: "Keep structured local tables shared across Agents, with nothing locked in one chat.",
        },
      },
      build: {
        eyebrow: "Build apps",
        title: "Design it. Run it. Point at what to change.",
        body: "Lay out screens on a Canvas, run your app in a simulator beside the Chat, and click any element to tell the Agent what to change.",
        cases: {
          canvas: {
            name: "Canvas",
            description: "Lay out every screen",
          },
          device: {
            name: "Device",
            description: "Run on iOS and Android",
          },
          browser: {
            name: "Browser",
            description: "Click an element, leave a note",
          },
        },
      },
      reviewUi: {
        eyebrow: "Review UI",
        title: "Walk the real app. Turn sign-off into a map.",
        body: "Type {command} and your Agent drives the real browser or simulator through the main path and edge branches, capturing paired light and dark screens into an offline UI Journey map with honest evidence.",
        themeSwitchLabel: "Review viewer appearance",
        themeLight: "Light viewer",
        themeDark: "Dark viewer",
        cases: {
          journey: {
            name: "Journey map",
            description: "Real captures across the main path",
          },
          branch: {
            name: "Edge branches",
            description: "Offline, retry, and empty states",
          },
          evidence: {
            name: "Honest evidence",
            description: "Separates verified from unverified",
          },
        },
      },
      docs: {
        eyebrow: "Docs & data",
        title: "Not just code. Docs, decks, and data.",
        body: "Ask any Agent to create a doc, deck, or spreadsheet, then edit it beside your Chat. Base keeps shared data every Agent can use. Editors by the {project} team.",
        formats: {
          docs: {
            name: "Docs",
            description: "Specs and notes",
          },
          slides: {
            name: "Slides",
            description: "Presentations",
          },
          sheets: {
            name: "Sheets",
            description: "Tables and trackers",
          },
          base: {
            name: "Base",
            description: "Shared data",
          },
        },
      },
    },
    agents: {
      title: [
        "Prompt from your phone. Run on your computer.",
        "With the Agents you already pay for.",
      ],
      lede: "Kick off tasks, follow live progress, and approve changes right from your phone. Every Agent runs locally on your computer with the subscriptions you already pay for, and your project files stay on your machine.",
      featureCta: "Explore Remote Control",
      showcase: {
        ariaLabel: "Remote control and multi-Agent capabilities",
        plansReelDescription:
          "Animated Bottega desktop workspace opening the Composer model picker, switching from Codex GPT-6.2-Sol to Claude Opus 5 mid-conversation, zooming into the in-thread model-switch message row, and pulling back to the full window.",
        replayPlans: "Replay model switcher",
        steps: {
          remote: {
            title: "Remote control from your phone",
            description:
              "Start tasks, watch live file edits, and approve local commands while away from your desk. Bottega Connect relays traffic without centrally storing your chats or project files.",
          },
          sync: {
            title: "Canvas & simulator sync on mobile",
            description:
              "Review and comment on your desktop Canvas from your phone, or touch-control live iOS and Android simulators running on your computer—with every action synced right back.",
            canvasHint: "Canvas · single-screen focus & synced comments",
            deviceHint: "Simulators · live stream & direct touch",
          },
          plans: {
            title: "Keep your existing Agent plans",
            description:
              "Connect straight to the Codex, Claude Code, Kimi Code, OpenCode, or local ACP CLIs already signed in on your computer—no duplicate subscriptions.",
            blogLink: "Why I subscribe to multiple AI plans",
          },
          handoff: {
            title: "Multi-Agent handoff",
            description:
              "Claude designs in Canvas, then hands implementation to Codex and mobile checks to Kimi. Every step reports back to the same Chat.",
          },
        },
        bridgePanel: {
          threadTitle: "Offline trails",
          prompt: "Add the offline fallback banner and run the tests on my Mac.",
          phoneIntro: "Ready to edit the banner and run the local offline test suite.",
          approvalEyebrow: "Approval needed",
          approvalHeading: "Run command",
          commandLabel: "Command",
          allowOnce: "Allow once",
          allowed: "✓ Allowed",
          allowSession: "Allow session",
          decline: "Decline",
          desktopApprovalTitle: "Command approval",
          approve: "Approve",
          phoneRunning: "Running pnpm test:offline…",
          desktopRunning: "Running locally on MacBook Pro…",
          workedFor: "Worked for 1 min 18 sec",
          edited: "Edited",
          ran: "Ran",
          testsPassed: "14 passed",
          phoneReply:
            "Added the offline fallback banner with cached elevation. All 14 offline tests passed on your Mac.",
          desktopReply:
            "Added the offline fallback banner with cached elevation and a retry bar. All 14 offline tests passed locally on your Mac.",
        },
        syncPanel: {
          canvasTab: "Canvas review",
          deviceTab: "Simulator touch",
          mobileBoard2: "Trail · 2 / 3",
          mobileBoard3: "Saved · 3 / 3",
          commentTitle: "Comment #1",
          commentSynced: "Synced to Mac",
          commentText: "Add an offline retry hint at the top",
          pcCommentSource: "Mobile Canvas note · Saved",
        },
        bento: {
          remoteTitle: "Remote control from your phone.",
          remoteDescription:
            "Approve runs, review Canvas, and tap live simulators away from your desk. Bottega Connect relays traffic without centrally storing your chats or files.",
          scenesAriaLabel: "Remote control scenes",
          scenes: {
            approval: {
              title: "Approve commands",
              description: "Allow local runs & follow live edits on Mac",
            },
            canvas: {
              title: "Canvas review",
              description: "Pin comments on desktop boards from mobile",
            },
            device: {
              title: "Simulator touch",
              description: "Control live iOS & Android simulators",
            },
          },
          plansSubtitle:
            "Use the AI subscriptions you already pay for—plug them right in without paying twice.",
          plansGridLabel: "16 supported AI plans",
        },
      },
    },
    trust: {
      title: ["Open source.", "Local files.", "Zero telemetry."],
      lede: "Bottega’s own code is MIT-licensed with no analytics, tracking, or crash reporting. Every Agent signs in directly with your own account.",
      github: "View on GitHub",
      points: [
        {
          title: "MIT-licensed core.",
          body: "Inspect every file, verify dependencies, or fork and build your own desktop release.",
        },
        {
          title: "Your local folder.",
          body: "Chats, Projects, Base, Apps, and Skills stay as readable files on your computer.",
        },
        {
          title: "Zero telemetry.",
          body: "No analytics, tracking, or crash reporting. Logs stay local unless you export them yourself.",
        },
      ],
      showcase: {
        ariaLabel: "Open source and zero-telemetry verification",
        cardTitle: "Inspect & build from source",
        copyCommands: "Copy commands",
        copied: "Copied",
        steps: {
          source: {
            title: "Open source. Zero telemetry.",
            description:
              "Bottega’s own code is MIT-licensed with zero tracking—your usage never reaches our servers, and logs stay local unless you export them yourself. Inspect the code, verify dependencies, or build it yourself.",
            note: "Bundled editors (Canvas, Slides, and Design System) keep their own licenses; review them before commercial distribution or hosting.",
          },
          relay: {
            title: "Connect forwards traffic only",
            description:
              "When you control your computer remotely from your phone with Bottega Connect, traffic travels between your devices through a tunnel without centrally storing your chats or project files. Turn it off anytime to stay purely local.",
          },
        },
        terminal: {
          cloned: "Cloned Bottega into ./Bottega",
          installed: "Dependencies installed",
          noTracking: "No analytics or tracking packages",
        },
        relayPanel: {
          phoneTitle: "Your phone",
          phoneSub: "Prompt · Approve",
          relayTitle: "Connect tunnel",
          relayStatus: "Forwards traffic only",
          relaySub: "No chat or file storage",
          computerTitle: "Your computer",
          computerSub: "Runs & saves locally",
          caption: "Your chats and project files stay on your computer—never stored centrally.",
        },
      },
    },
    apps: {
      eyebrow: "Apps · Dock · Widgets",
      title: ["Build AI-native Apps.", "Keep them one click away."],
      lede: "Describe an App and Bottega builds it — the data, the interface, the permissions. Pin it to Bottega Dock, next to the rest of your Mac, and let widgets keep an eye on your AI plans while you work.",
      cells: [
        {
          title: "Apps",
          tag: "describe → build → change",
          body: "Say what you need; get a working App with its own data and interface. Change it the same way — by chatting.",
        },
        {
          title: "Bottega Dock",
          tag: "replace or sit alongside",
          body: "A bar at the bottom of the screen for your Apps, Finder, Downloads and the Trash. The system Dock is always one click away.",
        },
        {
          title: "Widgets",
          tag: "live · private when you share",
          body: "AI limits and today’s usage, right on the Dock. Rings turn orange when a plan is running low.",
        },
      ],
      build: {
        eyebrow: "Apps",
        title: "Describe it. Bottega builds it.",
        body: "Build an AI fitness coach, an AI expense tracker, or something entirely your own. Bottega turns the idea into a working App, from data to interface. Four Apps ship with it:",
      },
      dock: {
        eyebrow: "Dock",
        title: "Your Apps, on their own Dock.",
        body: "Bottega Dock is a plugin for Apple silicon Macs running macOS 26.x or 27.x. Open your Bottega Apps from their own bar. Coexistence keeps the macOS Dock. Replacement requires a verified installation and your final confirmation. Physical macOS 26 validation, signed replacement, recovery after logout or restart, and display changes remain separate.",
        points: [
          "One click opens any Bottega App",
          "Coexistence keeps the macOS Dock",
          "Finder, Downloads and Mac apps fit alongside",
        ],
      },
      widgets: {
        eyebrow: "Widgets",
        title: "Widgets you build yourself.",
        body: "The Dock holds widgets, too, and you make them the way you make Apps: describe one, and your Agent builds it. Start with AI Limits — what’s left of every Agent’s plan — or ask for one that tracks a budget or this week’s workouts.",
        cases: [
          "Codex, Claude and Kimi, side by side",
          "Tokens and estimated cost for today",
          "This month’s total from Expense Tracker",
          "Days in a row, from Fitness Log",
        ],
      },
    },
    faq: {
      title: "Questions, answered.",
      lede: "Have another question? The team behind Bottega reads every issue.",
      issues: "Ask on GitHub",
      items: [
        {
          question: "Is Bottega free?",
          answer:
            "Yes. Using Bottega on your computer is free, and you run it with the Agent plans you already pay for. Bottega’s own code is MIT-licensed; bundled components keep their own licenses. Remote control from your other devices through Bottega Connect has a 7-day free trial and then needs a plan.",
          pricingLinkLabel: "See plans and pricing",
        },
        {
          question: "Which Agents does it work with?",
          answer:
            "Built-in support in Settings › Providers includes Codex, Claude Code, OpenCode, Cursor, Grok, Antigravity, Kiro, Pi, Muse Code, and fx. You can also add Kimi Code, Devin, and more from the ACP Registry, or connect local ACP Agents like Hermes Agent and DeepSeek Harness.",
        },
        {
          question: "Do I need API keys or a new subscription?",
          answer:
            "No. Keep using your existing Agent accounts or subscriptions—just sign in or enter your API key, depending on the Agent.",
        },
        {
          question: "Where is my data stored?",
          answer:
            "In a folder you choose on your computer. Chats, attachments, Projects, Base, Apps, and Skills are saved as readable files—copy the folder to back everything up.",
        },
        {
          question: "Can anyone read my Chats when I use remote control?",
          answer:
            "Bottega Connect protects your Chats in transit. The tunnel provider can access their contents while forwarding them. When end-to-end encryption arrives, your device will encrypt Chats before sending them, so the tunnel provider will only see encrypted data.",
        },
        {
          question: "Which platforms are supported?",
          answer:
            "Bottega has desktop installers for Apple silicon Macs, Windows (x64) and Linux (x64). With remote control on, you can also use Bottega on iOS and Android. See the Changelog for version and upgrade notes.",
        },
        {
          question: "Can I ship my own version?",
          answer:
            "Yes. Fork the repository, customize it, and build with three commands. Bottega’s own code is MIT-licensed, while bundled components keep their own licenses. Note that the Canvas, Slides, and Design System editors use the BaoCut Community License—commercial redistribution, bundling into commercial software, or commercial hosting requires a separate written license from their rights holders.",
        },
      ],
    },
  },
  blog: {
    metaTitle: "Building Bottega",
    metaDescription:
      "How I work with coding agents, from the first sketch to the final code review.",
    eyebrow: "Blog",
    title: "Building Bottega",
    introduction: "How I work with coding agents, from the first sketch to the final code review.",
    readPost: "Read article",
    leadSectionLabel: "Featured article",
    morePostsLabel: "More articles",
    outlineLabel: "In this article",
    pinnedLabel: "Pinned",
    topicNavLabel: "Blog topics",
    allTopics: "All",
    updatedLabel: "Updated {date}",
    topics: {
      workflow: {
        label: "Workflow",
        metaTitle: "Bottega Workflow — Multi-Agent Coding & Reviews",
        metaDescription:
          "Practical multi-agent workflows for building software in Bottega, from specs and UI verification to cross-model reviews.",
        pageTitle: "Bottega Workflow — Page {page}",
        pageDescription:
          "Page {page} of {total} in Bottega Workflow — multi-agent coding, verification, and review practices.",
      },
      philosophy: {
        label: "Product & Story",
        metaTitle: "Bottega Product & Story — Local-First Philosophy",
        metaDescription:
          "Why Bottega is built on T3 Code with zero telemetry, why we stay all-in-one, and how we think about pricing.",
        pageTitle: "Bottega Product & Story — Page {page}",
        pageDescription:
          "Page {page} of {total} in Bottega Product & Story — local-first design, pricing, and product philosophy.",
      },
    },
    authorCard: {
      eyebrow: "Written by",
      role: "Creator of Bottega",
      bio: "Building a local-first AI agent workspace with open-source core and zero product telemetry.",
      githubLabel: "GitHub",
      xLabel: "@thinkingjimmy",
    },
    related: {
      heading: "Keep reading",
      allPosts: "All articles",
    },
    pagination: {
      label: "Blog pagination",
      previous: "Previous",
      next: "Next",
      pageIndicator: "Page {page} of {total}",
      pageLabel: "Page {page}",
      pageTitle: "Building Bottega — Page {page}",
      pageDescription:
        "Page {page} of {total} — How I work with coding agents, from the first sketch to the final code review.",
    },
  },
  changelog: {
    metaTitle: "Bottega Changelog — Releases & Product Milestones",
    metaDescription:
      "Product milestones for Bottega — when each capability reached its first coherent form.",
    eyebrow: "Changelog",
    title: "What actually shipped.",
    introduction:
      "Product milestones, not internal iterations. Each date is when that capability first reached a coherent shape a person could use.",
  },
  privacy: {
    metaTitle: "Privacy",
    metaDescription:
      "Bottega does not collect usage data. What stays on your computer, what leaves it, and why.",
    eyebrow: "Privacy",
    title: "Your work stays yours.",
    introduction:
      "Bottega does not collect data about how you use it. The code that would send such data is not in the product, so there is nothing to turn off.",
    updated: "Last updated: 2026-12-26",
    sections: [
      {
        title: "What we do not collect",
        paragraphs: [
          "Bottega has no product analytics, no crash reporting, and no usage tracking, on the desktop, on the web, or on the phone.",
        ],
        items: [
          "No record of what you do, which features you use, or which models you choose.",
          "No crash or error reports.",
          "No analytics identifier: nothing ties what you do in the app to you, your account, your device, or your computer. Bottega Connect needs account and computer ids to work; the Bottega Connect section below lists them.",
        ],
      },
      {
        title: "Where your work stays",
        paragraphs: [
          "Your conversations, code, data, documents, and Apps are files on your own computer, in your project folders and in the Bottega home folder. You can open them without Bottega.",
        ],
        items: ["Logs and usage history are local files. Bottega does not send them anywhere."],
      },
      {
        title: "What leaves your computer",
        paragraphs: [
          "Some functions need the network. Each request below serves that function and nothing else.",
        ],
        items: [
          "The AI you chose: your messages and code go to the provider of the agent that you installed and selected. That provider's own terms apply.",
          "Agent installers and sign-in: when you click Install for Claude Code, Codex, or Antigravity CLI, Bottega runs that vendor's official install script (claude.ai, chatgpt.com, or antigravity.google) on the selected computer. Any sign-in code or API key you enter is sent to that computer's CLI over your active connection (through the Bottega relay when connected via Bottega Connect) and is never stored or logged by Bottega.",
          "Updates: the app asks GitHub for the latest version, with its own version and platform.",
          "Model lists and prices: public files from the providers and from GitHub.",
          "Link icons: for a link to a public website, the app asks Google's icon service for the icon, with the name of that website. Local and private addresses are never sent.",
          "Official template marketplace: when you open Space → Templates with an empty cache, view uncached template icons or previews from a cached catalog, click Refresh, preview, install, or update an official template, or when an agent requests an official template in chat (Bottega downloads the package from GitHub to inspect metadata and run static safety checks before showing the approval card, even if you later decline), Bottega fetches read-only template files from GitHub (openartifactsai/open-artifacts-templates). Install counting is disabled, open-artifacts.ai is never contacted, and your materials are sent only to the AI provider you chose when you create with a template.",
          "Agent feedback: when you ask an agent to report a problem with Bottega, it shows you the report in a card. From the card you open it as a new GitHub issue and submit it yourself, under your GitHub account. The report holds no message text, and others can read the issue. You can turn this off in Settings.",
          "Maps: a map view in Base asks OpenFreeMap for the area on the screen.",
          "Trace export: only to an address that you enter yourself in Settings.",
          "Managed policy: when an administrator deploys a signed remote policy file, the app fetches that policy document over HTTPS at startup. Nothing about the user is sent.",
        ],
      },
      {
        title: "Website analytics",
        paragraphs: [
          "The zero-telemetry promise covers the Bottega product itself. The public marketing website (www.getbottega.app) uses Google Analytics to measure site visits and traffic.",
        ],
        items: [
          "Google Analytics runs only on public marketing pages, never inside the Bottega desktop, web, or mobile apps.",
          "The desktop sign-in return page (www.getbottega.app/auth/desktop/) omits Google Analytics so sign-in callback parameters never reach third-party scripts.",
          "The page that the checkout returns you to (www.getbottega.app/purchase/done/) omits Google Analytics and sends no referrer, so the purchase id in its address never reaches third-party scripts.",
        ],
      },
      {
        title: "Bottega Connect",
        paragraphs: [
          "Bottega Connect is optional. It lets your phone reach your computer. When you sign in, the sign-in service and the Bottega relay hold your account, the names of your computers and devices, and the tokens for notifications. On desktop, the app also checks that the static sign-in return page on www.getbottega.app/auth/desktop/ is reachable (sending no account data) so your browser lands on a confirmation page and hands sign-in back locally.",
          "Your devices connect directly when possible or use a tunnel to your computer. The relay’s service logs record error rates and request times without identifying you.",
          "When you sign a device out, the relay records your account ID, the device key fingerprint, the sign-in ID, the revocation version and each affected computer’s response. A computer leaves the pending list when it confirms the sign-out. The relay keeps the revoked login identifier, account ID, key fingerprint and version until you delete the account. This stops the old login from working again. Each computer checks for missed requests every 15 minutes and acts as soon as it receives a revocation.",
          "To avoid showing the same alert twice, the relay syncs which sign-in alerts you’ve read and which devices you’ve confirmed. It uses identifiers for the account, device key, sign-in, computer and event, along with the event time. These records contain no alert text, device names or IP addresses. Read receipts and confirmations expire 30 days after the event. Confirmation applies only to that sign-in. Deleting your account clears these records. Each computer still controls access.",
          "After the free trial, remote control needs a Bottega Connect plan. Bottega’s own billing service keeps the plans, and Waffo Pancake processes the payments. The billing service records no activity: it only answers how many of your computers can have remote control on.",
        ],
        items: [
          "Plan state: the Bottega relay asks Bottega’s billing service for the state of your plan. Each question carries your account id and, when it is about one computer, the id of that computer in your account. No question includes any content of your work.",
          "When the relay asks: when you sign in, open the Connect page, or return to the app; when a computer starts, signs in, takes the place of another computer, or asks for its tunnel again; at the time that the relay gave a computer for its next check; when the first computer of your account turns remote control on (this question also carries the time); when one of your devices lists your computers or connects to one; when a computer sends agent activity to your phones; and about every five minutes, for each account that has a computer signed in. The five-minute questions carry account ids only.",
          "When a computer checks its own plan: a computer asks the relay for its plan at the moments listed above, and also when the relay tells it to check, when it loses its connection to the relay’s network, and when you run “bottega connect status” on it. Each request carries the same two ids and nothing else. If a request gets no answer, the computer asks again a minute later.",
          "Purchase: when you click Buy and pay in your browser, the billing service and Waffo Pancake receive your account id, your email, the plan that you chose, your language, the ids of the computer that you buy on and of the computer that you chose to keep, and the version of your plan that the app last saw. The email fills in the payment page; the billing service does not store it.",
          "Prices, payment check, and orders: when the sign-in view of the Connect page opens, the app asks for the prices, and that request says nothing about an account. When you return from the checkout, the relay asks the billing service about the purchase, with your account id and the id of the purchase. When you open your orders, the link carries your account id and your language, and no email.",
          "Payment details: your payment details and your billing address go only to Waffo Pancake, which handles them under its own privacy policy.",
          "Payment notices: when Waffo Pancake tells the billing service about a payment, its notice includes some data about the buyer: the email, the payment method, the card brand and last four digits, and the country of the billing address. The billing service does not store them.",
          "What the relay stores about your plan: the billing service’s last answer for your account, which the relay uses for one minute at most, and the time when your account first turned remote control on. When you start a purchase on a computer, the relay keeps your account id, the id of that computer, and the time for 30 minutes; a cleanup that runs every five minutes deletes the older records. When a computer must check its plan again, the relay keeps your account id, the id of that computer, the time from which it must check, and the time when the relay last told it, until the computer has checked. When the five-minute check runs out of time, the relay keeps the id of the account that it stopped at until the next run.",
          "What the billing service stores: your account id, the start and end of your trial, order ids, payment times, the currency and amounts, refund amounts, the price quotes of your purchases, the plan and the start and end of each paid period, and the ids of the computers that you chose to keep.",
          "Account deletion: when you delete your account, the billing service deletes your account record, your price quotes, and the ids of your computers. It keeps the orders, paid periods, refunds, and payment events, because they are records of payment, and replaces your account id in them with a mark that cannot be turned back into it. The relay deletes its own records of your account and then tells the billing service, with your account id. Until then, the relay keeps only your account id.",
          "Questions or a correction: email privacy@getbottega.app or open an issue in the Bottega repository on GitHub.",
          "A change to this page appears here with a new date.",
        ],
      },
    ],
  },
  terms: {
    metaTitle: "Terms of Service",
    metaDescription:
      "Usage rules, software licenses, billing, no-refund policy, user responsibilities, and disclaimers for Bottega and Bottega Connect.",
    eyebrow: "Terms of Service",
    title: "Clear rules for using Bottega.",
    introduction:
      "These terms govern your use of the Bottega website, desktop, web, and mobile applications, and hosted services such as Bottega Connect. By downloading, accessing, or using Bottega, you agree to these terms.",
    updated: "Last updated: 2026-12-22",
    privacyNote: "See how Bottega handles your data and what leaves your computer.",
    privacyLink: "Privacy Policy",
    pricingLink: "Plans and prices",
    sections: [
      {
        title: "Scope and acceptance",
        paragraphs: [
          "Bottega provides local-first workspace software together with optional hosted services, including Bottega Connect for remote access between your devices.",
        ],
        items: [
          "By downloading, accessing, or using Bottega or creating a Bottega Connect account, you agree to these terms and confirm you have legal capacity to enter into them.",
          "If you use Bottega on behalf of a company or other organization, you represent that you have authority to bind that organization to these terms.",
          "Specific paid plans or optional features may display additional terms at checkout or inside the app; those terms apply alongside this page.",
        ],
      },
      {
        title: "Product usage rules and accounts",
        paragraphs: [
          "You are responsible for how you configure Bottega, protect your credentials, and use any connected AI agents or hosted relay services.",
        ],
        items: [
          "Account and device security: keep your Bottega Connect credentials, linked computers, devices, pairing tokens, and third-party API keys secure, and revoke access promptly if a device or token is compromised.",
          "Acceptable use: do not use Bottega or Bottega Connect for unlawful activity, malware distribution, unauthorized access to third-party systems, or conduct that harms others.",
          "Hosted service integrity: do not attack, overload, resell without authorization, or circumvent device, tunnel, or connection limits on Bottega Connect or its relay infrastructure.",
          "Third-party AI providers: Bottega connects to AI agents and external services that you choose and install (such as Codex, Claude Code, OpenCode, Cursor, or Kimi Code). Your use of those services is governed by their own terms, billing, and usage policies.",
        ],
      },
      {
        title: "Software licenses and your content",
        paragraphs: [
          "Your files are stored locally on your devices (while prompts and code you send to AI agents are processed by the providers you choose), and bundled components remain governed by their respective licenses.",
        ],
        items: [
          "Your content stays yours: you retain all rights and ownership in your conversations, code, files, Base data, documents, and Apps. Bottega claims no ownership over your content.",
          "Component licenses: Bottega’s own core code is licensed under the MIT License, while bundled components keep their own licenses. In particular, the Canvas, Slides, and Design System editors use the BaoCut Community License and require separate written authorization from their rights holders for commercial redistribution, bundling into commercial software, or commercial hosting.",
          "Brand and website: the Bottega name, logo, and website design may not be used to imply official endorsement or to mislead users about the origin of a modified distribution.",
        ],
      },
      {
        title: "Paid plans and payment",
        paragraphs: [
          "Using Bottega on your own computer is free. Remote control of your computers from your other devices through Bottega Connect needs a plan after the free trial.",
        ],
        items: [
          "Free trial: each account gets one free trial of 7 days. It starts when the first computer on the account turns remote control on. During the trial, up to 3 computers can have remote control on. No card is needed.",
          "Plans: Basic lets 1 computer have remote control on. Pro lets 3 computers have remote control on at the same time. Phones, tablets, and computers that only control other computers are not counted. The current prices are on the pricing page.",
          "One-time purchase: a plan is a one-time purchase that is valid for one year from the moment of payment. It does not renew by itself, and no later payment is taken unless you buy again. If you buy again before the year ends, the new year is added after the current one.",
          "When a plan ends: when the trial or the year ends, remote control pauses on all your computers until a new purchase. Your computers stay signed in, and local use of Bottega on each computer is not affected.",
          "Payment and seller: payments are processed by Waffo Pancake, which is the seller of record for the transaction. The plan, the taxes that apply, and the total are shown before you confirm payment. Waffo Pancake sends your receipt and handles your payment details under its own terms.",
          "Changes to plans and prices: we can change what a plan includes or its price for later purchases. A change does not affect a year that you have already paid for.",
        ],
      },
      {
        title: "Refunds",
        paragraphs: [
          "There are no refunds after purchase, except where the law requires one. Use the free trial to decide before you buy.",
        ],
        items: [
          "No refunds: after a payment is processed, we do not give full or partial refunds, credits for unused time, or exchanges.",
          "Where the law requires a refund: nothing in these terms limits a right that the law does not let you waive. Such refunds are handled by Waffo Pancake, the seller of record.",
          "Refunds and chargebacks end access: when an order is refunded in full, or a chargeback is opened for it, the access that the order gave ends. A partial refund does not change your access.",
          "Check before you buy: check the plan and the total at checkout. Send questions about an order to support@getbottega.app.",
        ],
      },
      {
        title: "User breach and service termination",
        paragraphs: [
          "Violating these terms or abusing hosted services carries direct enforcement consequences and responsibility for resulting harm.",
        ],
        items: [
          "Suspension and termination: if you violate these terms, abuse Bottega Connect or its relay infrastructure, attempt to bypass technical or billing limits, or fail to pay applicable fees, we may limit, suspend, or terminate your account and hosted access with or without notice and without refund.",
          "Responsibility for breach: you are responsible for any losses, claims, liabilities, or reasonable costs arising from your breach of these terms, unlawful use of the service, infringement of third-party rights, or actions executed through your accounts, devices, or connected agents.",
          "Local files unaffected: suspending or terminating a hosted account stops access to Bottega Connect and related hosted services, but does not delete files stored locally on your own computer.",
        ],
      },
      {
        title: "Disclaimers and limitation of liability",
        paragraphs: [
          "Bottega software and hosted services (including beta features and Bottega Connect) are provided “as is” and “as available,” without warranties of any kind, express or implied.",
        ],
        items: [
          "Local execution risk: Bottega runs coding agents, terminals, and tools on your computer with your operating system user’s privileges—it is not a sandbox. You are solely responsible for reviewing commands, maintaining backups, and any changes made to your files, systems, or external services.",
          "AI output and service availability: AI models can generate inaccurate, incomplete, or unsafe results, and third-party providers or tunnel infrastructure may experience outages. Bottega does not guarantee output accuracy or uninterrupted uptime.",
          "Custom frontends and extensions: loading custom frontends, third-party MCP servers, or external skills is at your own risk.",
          "Limitation of liability: to the maximum extent permitted by applicable law, Bottega and its maintainers and contributors are not liable for any indirect, incidental, special, consequential, or punitive damages, or for loss of data, profits, or business. Total aggregate liability for any claim related to Bottega shall not exceed the amount you actually paid to Bottega for the paid service in the 12 months preceding the claim (or zero if you used only free features).",
        ],
      },
      {
        title: "Changes to these terms and contact",
        paragraphs: [
          "We may update Bottega features, modify or discontinue hosted or beta services, and revise these terms as the product evolves.",
        ],
        items: [
          "Updates: revised terms take effect when posted on this page with an updated date. Continuing to use Bottega after changes take effect constitutes acceptance of the revised terms.",
          "Severability: if any part of these terms is held unenforceable under applicable law, the remaining provisions stay in effect.",
          "Contact: email support@getbottega.app for account, billing, or terms inquiries, or open an issue in the Bottega repository on GitHub for general product questions.",
        ],
      },
    ],
  },
  purchaseDone: {
    metaTitle: "Bottega Connect purchase",
    metaDescription: "Go back to Bottega after the checkout of a Bottega Connect plan.",
    states: {
      paid: {
        title: "Payment received",
        body: "Go back to Bottega. Remote control returns by itself within a few minutes. If you kept another computer, open Bottega on it to bring it back right away.",
      },
      recorded: {
        title: "Your purchase is recorded",
        body: "Go back to Bottega to see your plan.",
      },
      "link-expired": {
        title: "This payment link has expired",
        body: "Open the plans in Bottega again to get a new one.",
      },
      "not-allowed": {
        title: "This purchase is not available for your account now",
      },
      unavailable: {
        title: "The payment page could not be opened",
        body: "Try again in a moment.",
      },
      unknown: {
        title: "Go back to Bottega to see your plan",
      },
    },
    backToBottega: "Back to Bottega",
    ifNotOpened: "If Bottega does not open, switch to it yourself. Your plan updates there.",
  },
  thanks: {
    metaTitle: "Special Thanks",
    metaDescription:
      "The open-source projects behind Bottega — special thanks to T3 Code and Open Artifact.",
    eyebrow: "Special Thanks",
    title: "Built with gratitude.",
    introduction:
      "Bottega stands on the work of open-source builders who chose to share their craft in public. These two projects make Bottega possible.",
    visitRepo: "View on GitHub",
    projects: [
      {
        id: "t3code",
        name: "T3 Code",
        repo: "pingdotgg/t3code",
        url: "https://github.com/pingdotgg/t3code",
        role: "Upstream foundation · MIT License",
        summary:
          "Bottega is a hard fork of T3 Code. Its desktop, web, and mobile architecture, event-sourced orchestration engine, and multi-provider runtime form the bedrock of Bottega.",
        note: "Thank you to Theo, Julius, and every T3 Code contributor for building a fast, open workspace for coding agents.",
      },
      {
        id: "open-artifact",
        name: "Open Artifact",
        repo: "JimLiu/open-artifact",
        url: "https://github.com/JimLiu/open-artifact",
        role: "Visual editors · Canvas, Docs, Slides & Sheets",
        summary:
          "Open Artifact powers the rich editors inside Bottega—letting you review and edit Canvas designs, Docs, Slides, Sheets, and Design Systems right beside your Chat.",
        note: "Thank you to JimLiu and the Open Artifact team for crafting editors that bring Agent output beyond plain text.",
      },
    ],
    closingTitle: "And to the open-source community",
    closingBody:
      "Thank you to every provider CLI team, open-source maintainer, and early user who files issues and pushes Bottega forward.",
    licensesLink: "View full component licenses on GitHub",
  },
  features: {
    sidebarLabel: "Features",
    onThisPage: "On this page",
    sidebarNavigation: "Feature documentation",
    breadcrumb: "Features",
    "why-all-in-one": {
      metaTitle: "All-in-one — Multi-Agent Workspace from Spec to Launch",
      metaDescription:
        "Plug in your existing AI Agent plans, switch models mid-thread, and keep specs, UI design, /review-ui checks, Base data, and mobile control together.",
      label: "All-in-one",
      menuCopy: "Switch agents without leaving the conversation.",
      deck: "Plug in the Agents you already subscribe to, and keep specs, UI design, live previews, pre-launch checks, and mobile control in one app. Your context stays in one place, and you stop jumping between tools.",
    },
    "remote-control": {
      metaTitle: "Remote Control — Steer Local Agents from Phone",
      metaDescription:
        "Sign in with your Bottega account to reach your computer from phone or web—approve commands, view synced Canvas and Device previews, and keep files local.",
      label: "Remote Control",
      menuCopy: "Check in from your phone or tablet while your Mac works.",
      title:
        "Step away from your desk and keep local tasks moving from your phone or another computer.",
      deck: "Sign in to the same Bottega account and your devices link automatically. Dispatch tasks, approve local commands, and follow threads and PR progress on the go—still backed by the Agent CLIs and files on your own machine.",
      rows: {
        bridge: {
          title: "Dispatch tasks and approve commands without returning to your desk",
          body: "Working with AI often means waiting minutes while your machine runs, then tapping once to approve. Grab coffee, commute, or lean back on the couch—open your phone to send prompts, approve local commands, and watch live diffs and test results.",
        },
        canvas: {
          title: "Your desktop Canvas, viewable and ready on mobile too",
          body: "Design reviews don’t have to wait until you’re back at your desk. Multi-screen Canvas boards open on your computer stay live-synced to your phone with single-board focus, touch zoom, and quick board switching—matching your desktop Canvas experience.",
          mobileSubtitle: "Saved · Board 3 / 3",
        },
        device: {
          title: "Touch and test live desktop simulators right from your phone",
          body: "iOS and Android simulators running on your computer aren’t tied to your monitor anymore. Mobile adapts the live simulator view for touch with a floating control bar for Home, app switcher, stream reload, iOS rotation, Android back, and quick switching across running simulators.",
        },
        relay: {
          title: "Connect forwards in real time while files stay on your computer",
          body: "Remote access never requires uploading your repository or chat history to cloud storage. Bottega Connect protects traffic in transit and forwards straight to your machine without centralized storage—preferring direct LAN links when on the same network, and working offline locally when Connect is off.",
        },
      },
      faq: {
        title: "Frequently asked questions about Remote Control",
        subtitle: "Every answer is already open—no expanding accordions one by one.",
        filterLabel: "Filter FAQ by topic",
        allTab: "All",
        groups: [
          {
            id: "connection",
            title: "Connection & devices",
            items: [
              {
                question: "Do I need a public IP, port forwarding, or a self-hosted VPN?",
                answer:
                  "No. Sign in with the same Bottega account on your computer and phone to link automatically. Devices on the same LAN connect directly first, and seamlessly switch to the Connect tunnel when you step out onto 5G or café Wi-Fi.",
              },
              {
                question:
                  "What else can I do from a phone or tablet besides chat and command approvals?",
                answer:
                  "Send voice notes, reorder queued prompts, review and merge PR cards inline, view and edit Base tables, inspect synced Canvas boards, touch live desktop simulators, and preview your computer’s localhost web apps through a secure loopback tunnel.",
              },
            ],
          },
          {
            id: "security",
            title: "Security & privacy",
            items: [
              {
                question: "Does the relay store my code or chat history?",
                answer:
                  "No. Conversations, source code, and project files stay on your own computer. Bottega Connect protects traffic in transit and only forwards in real time without centralized storage, and the product ships with zero telemetry.",
              },
              {
                question: "How are new devices checked, and what if I lose my phone?",
                answer:
                  "Each device holds its own DPoP identity key, and you can enable local approval for every first-time device connection in Settings. If your phone is lost, sign it out from a connected computer to revoke its Connect session on reachable, writable same-account hosts—check any incomplete sign-out notice and retry once the affected host is reachable and writable, and revoke any separate manual pairing sessions on the host itself.",
              },
            ],
          },
          {
            id: "plans",
            title: "Trial & plans",
            items: [
              {
                question: "Do I have to pay to use Bottega locally on my own computer?",
                answer:
                  "No. Local use—every Agent, App, Base view, and editor—is free forever. Remote control of your computer from a phone or another device through Bottega Connect needs either the free trial or a plan, on every network including home Wi-Fi.",
              },
              {
                question: "How many computers does a plan cover, and does it renew by itself?",
                answer:
                  "A plan sets how many computers can have remote control on: 1 with Basic, 3 with Pro. Phones, tablets, and computers that only control other computers are not counted. The free trial lasts 7 days on up to 3 computers and needs no card. A plan is a one-time purchase, valid for one year from the moment of payment, and it does not renew by itself.",
              },
            ],
          },
        ],
        contactTitle: "Want the full plan details and prices?",
        contactDescription:
          "See what Free, Basic, and Pro include and the pricing FAQ, or write to us anytime.",
        contactCta: "View pricing plans",
      },
    },
    "review-ui": {
      metaTitle: "Review UI — Interactive Offline UI Journey Sign-off",
      metaDescription:
        "Walk real web, iOS, and Android flows with /review-ui to capture paired light/dark screenshots, collapsible edge branches, and an honest Evidence report.",
      label: "Review UI",
      menuCopy: "Verify real screens with offline journey maps",
      title: "Walk the real app. Turn sign-off into a map.",
      deck: "You shouldn’t have to read code diffs to know every screen works. Type /review-ui and Bottega drives the real browser or simulator through your flow, delivering an offline interactive UI Journey map and honest evidence.",
      pillars: [
        {
          title: "Real captures, never faked",
          body: "Every screenshot comes from a live Browser or Device panel run—never mocked artboards and never color-inverted light captures pretending to be dark mode.",
        },
        {
          title: "Proved vs. unverified, clearly split",
          body: "Each review records the commit, device, locale, fixture status, and any paths environment limits kept unverified.",
        },
        {
          title: "Read-only and offline forever",
          body: "Review runs leave application code untouched and save a zero-network static bundle inside .bottega/ui-reviews/.",
        },
      ],
      stories: [
        {
          eyebrow: "Real browser & device capture",
          title: "Drive the live interface and pair light and dark captures.",
          body: "Your Agent taps, types, switches appearance, and captures real frames in Bottega’s Browser and Device panels. Toggle the whole journey between light and dark with one click.",
          points: [
            "Covers desktop web, narrow mobile viewports, and iOS/Android simulators",
            "Records exact dimensions and SHA-256 checksums for every captured image",
          ],
        },
        {
          eyebrow: "Main spine & collapsible branches",
          title: "Keep the happy path clear while inspecting every edge state.",
          body: "Most product regressions hide in empty states, offline retries, and validation errors. Review UI lays out the main flow left to right and folds edge branches right beneath the step that triggers them.",
          points: [
            "Automatic non-overlapping layout with smooth pan, zoom, and keyboard jumps",
            "Broken states are captured honestly instead of silently skipped",
          ],
        },
        {
          eyebrow: "Honest evidence report",
          title: "Know what was actually tested—and what wasn’t.",
          body: "Every review bundles an Evidence modal alongside readable REVIEW.md and structured journey.json files, clearly separating verified behavior from environment limitations.",
          points: [
            "Flags local fixture data vs. live backends so nothing is misread",
            "Send any rough edge straight back to Chat to fix and re-capture",
          ],
        },
      ],
    },
    apps: {
      metaTitle: "Build AI Apps with Your Coding Agents",
      metaDescription:
        "Turn Agent work into durable personal apps with their own UI, local data, and clear permissions. Explore Design Canvas, Kanban, Expense Tracker, and Fitness Log.",
      label: "Apps",
      menuCopy: "Custom apps built for your workflow",
      title: "Turn Agent work into apps you keep using.",
      deck: "Every App pairs a dedicated interface with local data and clear permissions, so useful tools never stay trapped inside chat logs.",
      screenshot: {
        alt: "Bottega Apps library showing an installed Bottega Design Canvas marked Ready",
        caption:
          "Installed Apps stay one click away in your Apps library with a clear ready state.",
      },
      sections: [
        {
          heading: "Built around your task",
          paragraphs: [
            "Instead of one generic dashboard, each App gets its own tailored UI and local data—while Chat remains right beside it whenever you want an Agent to help.",
            "Four first-party Apps ship out of the box: Design Canvas, Development Kanban, Expense Tracker, and Fitness Log.",
          ],
          points: [],
        },
        {
          heading: "Interface and data stay in sync",
          paragraphs: [
            "Every App connects cleanly to its underlying Base records—you work in a purpose-built interface, and your Agent reads or updates the exact same data.",
          ],
          points: [
            "Design Canvas previews interactive HTML directions and sends visual pins back to Chat.",
            "Development Kanban tracks implementation tasks and review notes as structured records.",
            "Expense Tracker turns natural-language expenses into a ledger and spending charts.",
            "Fitness Log records training sets and projects them onto a muscle heatmap.",
          ],
        },
        {
          heading: "Explicit permissions by design",
          paragraphs: [
            "Every App declares what data access it needs—read, add, edit, delete, or attachments—and asks for your approval before running.",
            "Share reusable Apps freely without ever bundling your local credentials or private workspace files.",
          ],
          points: [],
        },
      ],
    },
    customizable: {
      metaTitle: "Customize Apps Through AI Chat",
      metaDescription:
        "Customize any editable Bottega App by chatting with an AI Agent. Describe a change, update the source, and rebuild inside the same workspace.",
      label: "Customizable",
      menuCopy: "Edit any App just by chatting",
      title: "Edit any App just by chatting.",
      deck: "Want a new view, field, or layout? Open the App’s source Chat right inside Bottega, describe the change, and rebuild—no separate editor required.",
      screenshot: {
        alt: "Bottega Design Canvas detail screen with App and Data tabs, settings, Chat, and a More actions menu",
        caption:
          "Each App keeps its interface, underlying data, settings, and source actions in one view.",
      },
      sections: [
        {
          heading: "Change it like you built it",
          paragraphs: [
            "Pick Edit App from any editable App’s menu to open a standard Agent Chat attached to its source project.",
            "Describe what to add or fix in plain language—your chosen Agent updates the code and rebuilds the App right inside your workspace.",
          ],
          points: [],
        },
        {
          heading: "Using and editing stay separate",
          paragraphs: [
            "Day-to-day use and source editing live in separate Chats, so an ordinary request never accidentally rewrites your App’s code.",
          ],
          points: [
            "Use Chat works directly with the installed App and its records.",
            "Edit App opens the dedicated source project for safe changes.",
            "Data permissions stay scoped to the installed App at all times.",
          ],
        },
        {
          heading: "Real source code, never a black box",
          paragraphs: [
            "Inspect version history, open the source workbench, import updates, or share via GitHub whenever you like.",
            "Bottega only shows Edit App when real, editable source code is present—nothing is hidden behind opaque regeneration.",
          ],
          points: [],
        },
      ],
    },
    base: {
      metaTitle: "Local AI Database with Six Data Views",
      metaDescription:
        "Organize local data with AI chat in Bottega Base. Explore one set of records in table, list, Kanban, chart, gallery, and map views across Chats and Apps.",
      label: "Base",
      menuCopy: "Organize and explore data with your Agent",
      title: "Turn conversations into structured data.",
      deck: "Base is a local data space shared by you and every Agent. Log and query records in Chat, then explore the same data across six live views.",
      sections: [
        {
          heading: "Say what to track. Base builds the table.",
          paragraphs: [
            "Track expenses, inventory, or project tasks simply by chatting. Your Agent creates fields, logs new entries from text or receipts, and answers follow-up questions directly beside the table.",
          ],
          points: [],
        },
        {
          heading: "Six views. One source of truth.",
          paragraphs: [
            "Switch between Table, List, Kanban, Chart, Gallery, and Map without duplicating a single row—every view stays synced to the same local records.",
          ],
          points: [
            "Filter, sort, and group records in seconds.",
            "Compute values with formulas and link tables with relations.",
            "Attach receipts or images and inspect record history.",
            "Import and export CSV, JSON, and XLSX anytime.",
          ],
        },
        {
          heading: "Shared across Chats, Agents, and Apps",
          paragraphs: [
            "Keep a Base scoped to one Chat or share a Project Base across every Agent and conversation. Switch from Claude to Codex tomorrow and the same data is already there.",
            "Apps can also build tailored interfaces on top of Base, with explicit read and write permissions on every update.",
          ],
          points: [],
        },
        {
          heading: "Simple local backups",
          paragraphs: [
            "Everything lives in your chosen folder on disk. Quit Bottega and copy the folder to back up, or move it anytime in Settings › General › Move folder.",
            "For multiple devices, use Bottega Connect instead of file-sync folders like iCloud Drive, Dropbox, or OneDrive.",
          ],
          points: [],
        },
      ],
    },
    allInOneArticle: {
      blogCta: "Read the blog: Why Bottega is all-in-one",
      reviewUiLink: "Explore Review UI",
      baseLink: "Explore Base",
      steps: [
        {
          title: "Switch models, keep the thread.",
          paragraphs: [
            "Every model has its own sweet spot—design screens with Claude, build with Codex, and review with another model, all inside the same thread without switching apps.",
            "When one subscription hits a rolling limit mid-task, switch straight to another plan you already pay for and keep moving without waiting for a reset.",
          ],
          points: [
            "Relay by strength: design, build, and review in one continuous thread",
            "Keep moving when one plan hits its cap—switch to another subscription with quota left",
            "Get full value from every plan instead of leaving one half-unused",
          ],
        },
        {
          title: "Get the spec clear before AI starts.",
          paragraphs: [
            "Decisions made over a long chat get buried fast, and moving them to an external doc app cuts your AI off from the latest edits. In Bottega, your spec sits right beside the Chat as a live document—highlight any line to comment and revise it with your Agent.",
            "It stays in your local project so design, coding, and testing always read the latest version. Even after a thread is archived, open the doc anytime and click Ask agent to pick up where you left off.",
          ],
          points: [],
        },
        {
          title: "Design first, then change code.",
          paragraphs: [
            "Describing layouts in plain text almost always leads to rework. On Bottega’s Canvas, your Agent reads your spec directly to compare three visual directions side by side or lay out a full multi-step flow.",
            "If your repo has a DESIGN.md, Canvas follows your own tokens automatically instead of inventing a clashing style. Click any element to leave visual comments, settle the layout, and let your Agent code directly from the approved screens.",
          ],
          points: [],
        },
        {
          title: "See changes live. Fix them right away.",
          paragraphs: [
            "No more switching out to Xcode or Chrome, taking a screenshot, and writing a paragraph to explain which button is misaligned. Built-in Browser and phone simulators run right beside your Chat—and you can even open iOS and Android simulators side by side.",
            "Spot an issue? Click the live element directly to tell your Agent what to change, or draw an arrow right on an image attachment and verify the fix on the spot.",
          ],
          points: [],
        },
        {
          title: "Walk every corner before launch, not after.",
          paragraphs: [
            "Green unit tests don’t catch broken empty states, offline retries, or dark-mode glitches. Instead of taking an Agent’s word for it, run /review-ui to drive the real browser or simulator through every main path and edge branch, capturing real paired light and dark screenshots—never filter-faked dark mode.",
            "It runs read-only and saves an offline zoomable journey map with an honest evidence report separating what actually passed from what environment limits left unverified.",
          ],
          points: [],
        },
        {
          title: "Switch Agents anytime. Your data stays.",
          paragraphs: [
            "In most AI apps, structured notes and tables disappear into chat history the moment you switch models. Bottega saves them in local Project Base tables—log feedback with Claude today, query it with Codex tomorrow, and turn live records and real screenshots into editable Sheets and Slides decks in minutes.",
            "Every Base table, doc, Canvas, and deck also lives in Space with full-page visual previews across projects, stored as plain local files you can reopen with any Agent anytime.",
          ],
          points: [],
        },
        {
          title: "From Issue to merged PR, without leaving Bottega.",
          paragraphs: [
            "Stop copying links back and forth between GitHub, Linear, Jira, and chat windows. Bottega brings cross-project Issues and PRs straight into your workspace: filter open work by project or status, open an Issue to launch a linked Agent thread, or check out any PR into an isolated Git worktree without disturbing your active branch.",
            "Once your Agent opens a PR, an expandable PR card lands directly in Chat with CI check status, prioritized review comments, and diff stats. Click once to send failures or review notes back to the Agent, walk through changes with the review guide, and merge when every check is green.",
          ],
          points: [
            "Track GitHub, GitLab, Linear, and Jira Issues across projects with linked threads",
            "Inspect checks and review comments in inline Chat PR cards, then fix or merge in one click",
            "Walk changes with review guides, code diffs, and isolated Git worktree checkout",
          ],
        },
        {
          title: "Step away without pausing your computer.",
          paragraphs: [
            "Working with Agents means kicking off a task and approving steps while your computer does the heavy lifting. Grab coffee or commute without stalling progress: start tasks, approve commands, reorder queued messages, or send voice notes straight from your phone.",
            "On iPad and foldables, review PRs, Base tables, or live previews side by side with Chat. Working across a home desktop and a laptop? Move the same thread straight onto your other computer with per-direction permissions—your files and CLIs never leave your machines.",
          ],
          points: [],
        },
      ],
    },
  },
  demo: {
    chrome: {
      newThread: "New thread",
      apps: "Apps",
      settings: "Settings",
      usage: "Usage",
      noProject: "No project",
      working: "Working",
      needsInput: "Input",
      done: "Done",
      settled: "Settled",
      ledger: "Ledger",
      analysis: "Analysis",
      date: "Date",
      amount: "Amount",
      category: "Category",
      note: "Note",
      sum: "Sum",
      ready: "Ready",
      appTab: "App",
      dataTab: "Data",
      askAnything: "Ask anything",
      approveForMe: "Approve for me",
      currentAgent: "Current Agent: {name}",
      currentModel: "Current model: {name}",
      recommended: "Recommended",
      anotherApproach: "None of these; tell the Agent another approach",
      workedFor: "Worked for {duration}",
      ageNow: "now",
      ageMinutes: "{count}m",
      ageHours: "{count}h",
      ageDays: "{count}d",
      device: "MacBook Pro",
    },
    sidebarFooter: {
      ringAriaLabel: "{agent} usage: {left}% left",
      usageDialogLabel: "Agent usage details",
      usageListLabel: "Agent usage",
      updatedJustNow: "Updated just now",
      leftPercent: "{left}% left",
      close: "Close",
      window5h: "5-hour window",
      window7d: "7-day window",
      windowSession: "Session window",
      windowWeekly: "Weekly quota",
      resetsIn: "Resets in {duration}",
      paceUnder: "Under pace",
      paceOn: "On pace",
      paceAhead: "Ahead of pace",
      settingsTitle: "Workspace settings",
      appearance: "Appearance",
      light: "Light",
      dark: "Dark",
      sidebarQuota: "Sidebar quota",
      agentRings: "Agent rings",
      approvals: "Approvals",
      privacy: "Local privacy",
      privacyValue: "Zero telemetry · Local only",
      shortDurations: {
        codex5h: "3h 18m",
        codex7d: "4d 12h",
        antigravity5h: "2h 40m",
        antigravityWeekly: "5d",
        claudeSession: "1h 52m",
        claudeWeekly: "3d 6h",
      },
      durations: {
        codex5h: "3h 18m",
        codex7d: "4d 12h",
        antigravity5h: "2h 40m",
        antigravityWeekly: "5d",
        claudeSession: "1h 52m",
        claudeWeekly: "3d 6h",
      },
    },
    model: {
      search: "Search models...",
      noModels: "No models found",
      favorites: "Favorites",
      showMore: "Show more",
      showLess: "Show less",
      speed: "Response speed",
      model: "Model",
      effort: "Reasoning",
      switchFollowUpAsk: "Continue with Opus 5 and polish the card spacing and contrast.",
      switchFollowUpReply:
        "Picked up the thread—tightened the card hierarchy and raised offline badge contrast.",
      efforts: {
        low: "Low",
        medium: "Medium",
        high: "High",
        xhigh: "Extra High",
        max: "Max",
        ultra: "Ultra",
      },
    },
    apps: {
      items: [
        { name: "Design Canvas", description: "Turn ideas into an editable visual canvas" },
        {
          name: "Development Kanban",
          description: "Plan tasks, progress, and findings on one board",
        },
        { name: "Expense Tracker", description: "Track spending by category and over time" },
        { name: "Fitness Log", description: "Log workouts and see which muscles worked" },
      ],
    },
    baseViews: [
      {
        name: "Table view",
        tab: "Table",
        blurb: "Typed columns, sorts, filters, a sum on any of them",
      },
      { name: "Chart view", tab: "Chart", blurb: "Share by category, spend by day" },
      { name: "Gallery view", tab: "Gallery", blurb: "The attachment column, as thumbnails" },
      { name: "Map view", tab: "Map", blurb: "The location column, as pins" },
    ],
    ledger: {
      categories: ["Transit", "Equipment", "Groceries", "Health", "Eating out"],
      notes: [
        "Didi, airport run",
        "Apple Store",
        "Hema Fresh",
        "Gym, quarterly",
        "Ramen Ikkousha",
        "High-speed rail",
        "Corner market",
        "Team lunch",
        "Airport express",
        "Weekend run",
        "Monitor arm",
        "Coffee, twice",
        "Pharmacy",
        "Metro top-up",
        "Mechanical keyboard",
        "Hema Fresh",
        "Noodles, late",
        "Dentist",
      ],
      categoryShare: "Category share",
      dailySpend: "Daily spend",
      topExpenses: "Largest expenses",
      receipt: "Receipt",
      location: "Location",
      where: "Where",
      label: "Label",
    },
    kanban: {
      tabs: ["Tasks", "Findings", "All"],
      lanes: ["In progress", "Review", "Done"],
      task: "Task",
      source: "Source",
      doc: "Doc",
      titles: [
        "Port the settings panel under Agents",
        "Cover the CLI import path with integration tests",
        "Audit the auto-update flow",
        "Explain the ACP handshake in the docs",
        "Rename /settings/backends without breaking bookmarks",
        "Trim the onboarding copy to 42 words",
        "Define the install protocol",
        "Split publish identity from fetch source",
        "Ship the 0.2.0 release notes",
      ],
    },
    canvas: {
      live: "Live",
      focus: "Focus",
      directions: "Directions",
      compare: "Compare",
      browse: "Browse",
      element: "Element",
      region: "Region",
      desktop: "Desktop",
      tablet: "Tablet",
      mobile: "Mobile",
      fit: "Fit",
      anchors: "Anchors",
      selectedCount: "{count} selected",
      stale: "stale",
      clear: "Clear",
      addToChat: "Add to Chat",
    },
    fitness: {
      trainingRecord: "Fitness Log · Training record",
      title: "Coverage, not coaching",
      subtitle:
        "Counts completed sets only. Log and correct entries through Use Chat or the data table.",
      revision: "Revision",
      createPlan: "Create training plan",
      coverage: "Coverage",
      heatmap: "Muscle heatmap",
      body: "Body",
      male: "Male",
      timeRange: "Time range",
      last30Days: "Last 30 days",
      front: "Front",
      back: "Back",
      intensity: "Coverage intensity",
      offlineCatalog: "Offline catalog · 1324 exercises",
      exerciseCatalog: "Exercise catalog",
      clearFilters: "Clear filters",
      search: "Search",
      searchHint: "Name, alias, muscle, or equipment",
      bodyPart: "Body part",
      muscleRegion: "Muscle region",
      equipment: "Equipment",
      all: "All",
      exercises: "1324 exercises",
      showing: "Showing 1–24",
      groups: ["Chest", "Upper legs", "Back", "Shoulders", "Arms"],
    },
    widgets: {
      limits: "AI Limits",
      usage: "AI Usage",
      spend: "Monthly spend",
      streak: "Workout streak",
      leftInWindow: "Left in this window",
      today: "Today",
      tokens: "tokens",
      estimatedCost: "≈ {cost} estimated cost",
      inMonth: "in September",
      month: "September",
      streakUnit: "days in a row",
      days: "days",
    },
    artifact: {
      title: "Bottega website · Homepage",
      viewCanvas: "View canvas",
      closeCanvas: "Close canvas",
      viewDesign: "View design",
      artboard: "Artboard",
      page: "Page {number}",
      askAgent: "Ask Agent",
      zoom: "Canvas zoom",
      play: "Play",
      stop: "Stop",
      feedback: "On the Canvas, choose a design, leave a comment, and pick Send to Agent.",
      boards: {
        desktop: {
          title: "Desktop homepage",
          description: "Put the workspace and phone preview up front.",
        },
        mobile: {
          title: "Mobile homepage",
          description: "Give the product preview one readable column.",
        },
        dark: {
          title: "Dark homepage",
          description: "Use the dark palette and onboarding wallpaper.",
        },
      },
    },
    heroArtifact: {
      title: "Weekend Atlas · App screens",
      viewDesign: "View screen",
      feedback: "Comment on a screen and pick Send to Agent to revise it.",
      boards: {
        explore: {
          title: "Explore",
          description: "Search nearby trails with quick filters and route cards.",
        },
        trail: {
          title: "Trail",
          description: "Topographic map, walk metrics, notes, and Start walk.",
        },
        saved: {
          title: "Saved",
          description: "Bookmarked routes filtered by walked or to try.",
        },
      },
    },
    chats: {
      mobileAppDesign: {
        title: "Design the mobile app",
        ask: "Design the Weekend Atlas app for iPhone: Explore, Trail and Saved.",
        trace: [
          "Reviewed the Weekend Atlas trail notes and palette",
          "Built Explore, Trail, and Saved artboards on Canvas",
        ],
        reply: "The three screens are on the Canvas. Press Play to tap from Explore into a trail.",
        status: "Polishing the app screens",
      },
      websiteDesign: {
        title: "Design the Bottega website",
        ask: "Design our homepage with the product preview up front and a clear download button.",
        trace: [
          "Reviewed the website and App branding",
          "Built three homepage artboards on Canvas",
        ],
        reply: "The homepage is ready to review on Canvas. Press Play to try the theme switch.",
        status: "Polishing the homepage",
      },
      settingsPanel: {
        title: "Port the settings panel",
        ask: "Move the backend settings under Agents and keep the deep links working.",
        trace: ["Read 9 files in components/settings", "Found 12 call sites"],
        reply:
          "Three ways to do it, and they differ only in what happens to links people already saved.",
        bullets: [
          "The 12 call sites are mechanical either way.",
          "What is not mechanical is the two deep links and the command palette entry.",
          "So the question is really what you want to promise about old links.",
        ],
        question: {
          eyebrow: "Main Agent · Route strategy",
          text: "The old settings routes are bookmarked. How should I move them?",
          options: [
            {
              label: "Keep them as redirects",
              description:
                "Old paths resolve to the new ones; bookmarks and the palette keep landing.",
            },
            {
              label: "Hard rename",
              description: "Cleanest tree, but every link anyone saved stops working.",
            },
            {
              label: "Ship both for one release",
              description: "Two live routes now, drop the old pair in 0.3.0.",
            },
          ],
        },
      },
      changelog: {
        title: "Draft the changelog",
        ask: "Summarise this week's merges for the changelog page.",
        trace: ["Read 24 commit messages", "Edited docs/changelog/README.md"],
        reply: "Six entries. The week reads as one story, not as a list of merges.",
        bullets: [
          "Six entries, newest first, each one line.",
          "The two internal refactors are folded together — nobody outside the repo felt them.",
          "Dates are absolute, not relative: a changelog is read months later.",
        ],
      },
      importTests: {
        title: "Cover the CLI import path",
        ask: "Add integration tests for importing existing CLI sessions.",
        trace: ["Read the import module", "Ran 48 tests"],
        reply: "All green, and one path that had no test before now has one.",
        bullets: [
          "48 tests pass, including the four new ones.",
          "A malformed session file now fails the import, not the App.",
          "Fixtures live beside the module, so the next reader finds them.",
        ],
      },
      onboarding: {
        title: "Trim the onboarding copy",
        ask: "The first-run screen reads like a manual. Cut it to what someone needs before their first Chat.",
        trace: ["Read 4 onboarding screens", "Edited onboarding.ts in 5 locales"],
        reply: "Everything I cut was something the interface already says on its own.",
        bullets: [
          "140 words down to 42.",
          "The permission explainer moved to the place where permission is chosen.",
          "All five locales rewritten, not machine-translated from the English.",
        ],
      },
      updatePath: {
        title: "Audit the update path",
        ask: "Walk the auto-update flow and tell me where a half-downloaded release can strand someone.",
        trace: ["Traced 3 update states", "Ran the updater suite"],
        reply: "One real hole, and it is the one you would hit on a flaky connection.",
        bullets: [
          "One real hole: an interrupted install leaves the button reading Installing forever.",
          "Everything else recovers on relaunch — the download resumes from its own ledger.",
          "Suggested fix: treat a missing installer process as a failed phase, not a pending one.",
        ],
        status: "Reading electron/main/updater.ts",
      },
      settingsRoutes: {
        title: "Rename the settings routes",
        ask: "Rename /settings/backends to /settings/agents without breaking anyone's bookmarks.",
        trace: ["Found 12 call sites", "Edited 12 files"],
        reply: "Renamed everywhere, and nobody's bookmark notices.",
        bullets: [
          "12 call sites renamed, none of them by search-and-replace.",
          "The old route is a redirect, so bookmarks and the palette both still land.",
          "Route tests green.",
        ],
      },
      iconGrid: {
        title: "Compare the two icon grids",
        ask: "The sidebar icons look a pixel off from the Composer's. Which grid is wrong?",
        trace: ["Measured 14 icon slots", "Read sidebar-row.tsx"],
        reply: "Neither grid is wrong. What looks like a misalignment is a deliberate 1px of air.",
        bullets: [
          "Neither grid is wrong — both slots are 16px.",
          "The sidebar puts a 14px mark inside its slot; the Composer's icon fills it.",
          "What you are seeing is the slot, not the icon.",
        ],
      },
      acp: {
        title: "Explain the ACP handshake",
        ask: "Walk me through what happens between launching a CLI and the first token arriving.",
        trace: ["Read the ACP session module", "Traced 6 messages"],
        reply: "Three round trips before the first token. Everything after them is one stream.",
        bullets: [
          "initialize — the client states what it can render.",
          "session/new — the CLI opens a session against your working directory.",
          "session/prompt — everything after this is streaming on the same channel.",
        ],
      },
    },
    handoff: {
      chatTitle: "Unify the nav bar",
      userLabel: "You",
      request: "Can you simplify the navigation and make it work on desktop and mobile?",
      reply:
        "I’ve picked a simpler layout in Canvas. I’ll ask Codex to build it and Kimi to check the mobile layout.",
      groupLabel: "{count} subagents",
      completed: "{count} completed",
      reel: {
        replay: "Replay Handoff",
        description:
          "A Bottega Chat hands work to Codex and Kimi, then opens the Codex conversation in the third column.",
      },
      inspector: { parent: "Belongs to", completed: "Completed", close: "Close subagent details" },
      tasks: {
        codex: {
          title: "Build the navigation",
          summary: "Built from the Canvas design",
          intro:
            "I’ll use the Canvas layout to build the desktop navigation and check keyboard navigation.",
          report:
            "I built the navigation in React. The active, hover, and focus states match Canvas, and every item works with the keyboard.",
        },
        kimi: {
          title: "Review the mobile layout",
          summary: "Checked the compact menu",
          intro: "I’ll check the compact menu, tap targets, and labels at narrow widths.",
          report:
            "The menu fits at 320 px. I found one label that wraps onto two lines and suggested a shorter name.",
        },
      },
    },
    build: {
      canvas: {
        chatTitle: "Design the mobile app",
        request: "Design the Weekend Atlas app for iPhone: Explore, Trail and Saved.",
        reply: "The three screens are on the Canvas. Press Play to tap from Explore into a trail.",
        link: "View canvas",
        feedback: "Comment on a screen and pick Send to Agent to revise it.",
        author: "You",
        comment: "Put a photo on each card, and show how long the walk takes.",
        send: "Send to Agent",
      },
      device: {
        chatTitle: "Build the iOS app",
        request: "Build the app from the Canvas and run it on the iPhone.",
        reply:
          "Weekend Atlas is running on iPhone 18 Pro. I tapped through Explore, Trail and Saved and fixed two things:",
        fixes: [
          "The sheet no longer covers the route.",
          "Long trail names wrap instead of clipping.",
        ],
      },
      browser: {
        chatTitle: "Landing page",
        request: "Start the landing page and open it in the browser.",
        reply:
          "It’s running at {url} in the browser panel. Click anything on the page and tell me what to change.",
        note: "Use the dark green from the app, and make this button bigger.",
        tools: ["Select", "Region", "Draw", "Erase"],
        attach: "Attach",
      },
    },
    docs: {
      docs: {
        chatTitle: "Pilot rollout",
        request: "Write the rollout plan for the trail pilot.",
        reply:
          "The plan is in Docs: six trails to start with, what to check before the pilot, and how we collect feedback.",
        link: "Open doc",
      },
      slides: {
        chatTitle: "Pilot deck",
        request: "Turn the rollout plan into a short deck for Friday.",
        reply: "Three slides: the pitch, how to find a route, and the first six trails.",
        link: "Open deck",
      },
      sheets: {
        chatTitle: "Pilot tracker",
        request: "Track the pilot trails in a sheet.",
        reply:
          "Six trails with distance, terrain and photos. Totals are in row 8, and two trails are still planned.",
        link: "Open sheet",
      },
      base: {
        chatTitle: "August spending",
        request: "Add these receipts to my {table}.",
        reply:
          "Added 16 rows to {table} in Base. The total comes to {sum}, and any Agent can read them next time.",
        link: "Open table",
      },
    },
    reviewUi: {
      chatTitle: "Verify Weekend Atlas",
      openMapLink: "Open review map",
      viewerTitle: "Weekend Atlas · Trail flow review",
      viewerSubtitle: "iOS 26 · Offline bundle",
      themeLight: "Light",
      themeDark: "Dark",
      evidenceLabel: "Evidence",
      verifiedBadge: "Verified",
      testedBadge: "Tested",
      chats: {
        journey: {
          request: "/review-ui Walk Explore, Trail, and Saved and build the sign-off map.",
          reply:
            "Captured all 3 main screens on iPhone 18 Pro in both light and dark themes and opened the offline review map in the browser panel.",
        },
        branch: {
          request:
            "/review-ui Also check offline retry and empty Saved states—don’t skip edge cases.",
          reply:
            "Expanded the edge branches under 02 Trail: offline mode keeps cached elevation with a working retry bar, and empty Saved routes back to Explore.",
        },
        evidence: {
          request: "/review-ui Include an Evidence report showing what was proved vs. skipped.",
          reply:
            "Generated REVIEW.md and journey.json: 5 captured states passed SHA-256 checks; live payment callbacks are marked unverified without sandbox credentials.",
        },
      },
      screens: {
        explore: "Home feed · 402×874",
        trail: "Detail & save · Branch point",
        saved: "Saved list · Offline cache",
      },
      edges: ["Open trail", "Save"],
      branchPill: "↳ Branches: offline retry & empty state (+2 nodes)",
      branchMeta: "5 real captures · 0 mocked",
      branchPanelTitle: "02 Trail · Edge branches (2 expanded)",
      branchPanelTag: "Authentic capture",
      branches: [
        {
          title: "Offline load error",
          body: "Keeps cached elevation details and shows an inline retry banner instead of a blank screen.",
        },
        {
          title: "Empty Saved list",
          body: "Clearing all saved routes shows a clear empty state with a primary button back to 01 Explore.",
        },
      ],
      evidence: {
        title: "Evidence · Honest verification report",
        subtitle: "Weekend Atlas · commit 8d4f2a1 · iPhone 18 Pro (402×874)",
        fixtureBadge: "Fixture Data",
        verifiedHeading: "Verified (3)",
        verified: [
          "Full Explore → Trail → Saved navigation and save-state sync",
          "Paired light and dark screenshots across all 3 main screens",
          "Offline retry recovery and empty Saved guidance verified live",
        ],
        unverifiedHeading: "Unverified & limitations (2)",
        unverified: "Live Apple Pay callback (sandbox credentials unavailable locally)",
        limitation: "Captured against local fixture trails rather than live weather API",
        runtime: "runtime: Bottega Device Panel",
        checksum: "locale: en-US · SHA-256 verified",
      },
    },
    baseVisual: {
      schemaLabel:
        "A receipt sent into a Chat, and the row Base records from it in the column beside the conversation",
      chatLedger: "Expenses",
      askReceipt: "Log this receipt.",
      replyReceipt: "Logged it — {row}.",
      typesLabel: "Column types",
      columnTypes: [
        "Text",
        "Number",
        "Date",
        "Select",
        "Checkbox",
        "URL",
        "Location",
        "Attachment",
        "Formula",
        "Relation",
      ],
      schemaCaption:
        "Base is the Chat's third column, not a window of its own. The tool names are the product's own: base_describe reads the columns and the current revision, base_insert_rows writes the row under a caller-supplied id. This ledger uses four of the ten column types below.",
      viewsLabel: "One Base cycling through its table, list, Kanban, map, chart, and gallery views",
      viewNames: ["Table", "List", "Kanban", "Map", "Chart", "Gallery"],
      viewsCaption:
        "Six view types, and only six: table, list, kanban, map, chart, gallery. Nothing under the tab bar is a copy — every view reads the same eighteen rows plus a filter, a sort, and a little configuration. Kanban groups by the select column, Map binds the location column, Gallery binds the attachment column.",
      chatsLabel:
        "Three frames of one workspace: a Chat filing a receipt, the Project Base the row lands in, and a second Chat reading the month's total back out",
      chatMonthly: "Monthly spend",
      askMonthly: "How much did I spend last month?",
      replyMonthly: "{count} records, {sum} in total.",
      baseOwner: "One Project Base",
      noteFile: "Hand the receipt over —\nthe Agent writes the row",
      noteStore: "The row lands in Base,\nnot in this Chat",
      noteReuse: "Ask again from another Chat",
      noteSame: "and the total is read back\nout of those same rows",
      chatsCaption:
        "Three frames of the same workspace, top to bottom. Everything outside the handwriting is the product's own: the row named in the first reply is the first row of the Base below it, and the total in the last reply is that Base's own summary — the second Chat is not told the answer, it reads it.",
    },
  },
} as const;
