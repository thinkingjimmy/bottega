/**
 * [INPUT]: Has no runtime dependencies
 * [OUTPUT]: Exports the canonical English comparison hub and competitor comparison copy
 * [POS]: Canonical English baseline for /compare/ and all four /compare/[slug]/ pages
 * [PROTOCOL]: Update this header when making changes.
 */

export const compareEn = {
  hub: {
    metaTitle: "Compare Bottega vs T3 Code, Codex, Claude & Cursor",
    metaDescription:
      "Side-by-side comparisons of Bottega vs T3 Code, Codex App, Claude Desktop, and Cursor across multi-agent support, local data, editors, and privacy.",
    eyebrow: "Compare",
    title: "How Bottega compares.",
    introduction:
      "Every tool makes different trade-offs. Here is an honest look at where Bottega shines—and where another tool may fit you better.",
    readComparison: "Read comparison",
    overviewTitle: "At a glance",
    overviewColumns: ["Tool", "Multi-Agent", "Visual editors & Base", "Telemetry", "Open source"],
    overviewRows: [
      {
        name: "Bottega",
        multiAgent: "Codex, Claude, Kimi, OpenCode & ACP",
        editors: "Canvas, Docs, Slides, Sheets & Base",
        telemetry: "None (code removed)",
        openSource: "MIT core",
      },
      {
        name: "T3 Code",
        multiAgent: "Multi-provider CLI workspace",
        editors: "Code & diff focused",
        telemetry: "Includes analytics & tracing",
        openSource: "Open source",
      },
      {
        name: "Codex App",
        multiAgent: "Codex / OpenAI focused",
        editors: "Code & thread focused",
        telemetry: "Vendor-managed",
        openSource: "Closed source",
      },
      {
        name: "Claude Desktop",
        multiAgent: "Claude focused",
        editors: "Artifacts & chat",
        telemetry: "Vendor-managed",
        openSource: "Closed source",
      },
      {
        name: "Cursor",
        multiAgent: "IDE with bundled models",
        editors: "Full code IDE",
        telemetry: "Vendor-managed",
        openSource: "Closed source",
      },
    ],
    ctaTitle: "Try Bottega with the plans you already pay for.",
    ctaBody:
      "Download for Apple silicon Mac and run Codex, Claude Code, Kimi Code, and OpenCode in one local workspace.",
  },
  ui: {
    breadcrumb: "Compare",
    sidebarLabel: "Compare",
    allComparisons: "All comparisons",
    onThisPage: "On this page",
    updated: "Updated 2026-11-29",
    methodology: "Based on public documentation and Bottega’s shipped features.",
    sectionSummary: "At a glance",
    sectionDesign: "Design & experience",
    designExperienceBody:
      "Bottega shares T3 Code’s underlying engine, but designs its own desktop and mobile interfaces. See side-by-side comparisons and the thinking behind some of these choices in Design notes.",
    readDesignNotes: "Read design notes",
    sectionMatrix: "Feature comparison",
    sectionDifferences: "Key differences",
    sectionFaq: "Common questions",
    chooseBottega: "Choose Bottega if",
    chooseOther: "Choose {name} if",
    dimension: "Capability",
    bottega: "Bottega",
    ctaTitle: "Ready to try Bottega?",
    ctaBody: "Keep your existing Agent accounts and subscriptions. All your files stay local.",
    exploreAgents: "Explore Agents",
    exploreBase: "Explore Base",
  },
  pages: {
    "t3-code": {
      competitor: "T3 Code",
      navLabel: "vs T3 Code",
      metaTitle: "Bottega vs T3 Code: Local Data, Editors & Privacy",
      metaDescription:
        "Looking for a T3 Code alternative? Compare Bottega vs T3 Code across visual editors (Canvas, Docs, Slides, Sheets), local Base data, and zero telemetry.",
      tag: "Upstream fork · Editors, Base & zero telemetry",
      cardSummary:
        "Bottega starts from T3 Code’s open foundation and adds visual editors, shared local Base data, and zero telemetry.",
      title: "Bottega vs T3 Code",
      deck: "Bottega is a hard fork of T3 Code. If you love T3 Code’s multi-agent coding engine but want visual editors, shared local data, and zero telemetry, here is how they differ.",
      chooseBottega: [
        "You want zero telemetry—analytics, crash reporting, and connection tracing code are removed from Bottega, not merely toggled off.",
        "You want Canvas, Docs, Slides, Sheets, and Base right beside Chat so work goes beyond code and diffs.",
        "You want structured data in Base that stays on disk and carries across different Agents and Chats.",
      ],
      chooseOther: [
        "You want upstream T3 Code features the exact day they land—Bottega syncs engine updates slightly behind upstream.",
        "You only edit existing code repositories and prefer a pure code-and-diff interface without Base or visual editors.",
        "You want to run the official T3 Code distribution directly from the T3 team.",
      ],
      matrix: [
        {
          label: "Shared foundation",
          bottega: "Hard fork of T3 Code’s orchestration & provider engine",
          other: "Original upstream project",
        },
        {
          label: "Multi-Agent CLIs",
          bottega: "Codex, Claude Code, Kimi, OpenCode, ACP & more",
          other: "Codex, Claude Code, Cursor, OpenCode & more",
        },
        {
          label: "Visual editors beside Chat",
          bottega: "Built-in Canvas, Docs, Slides & Sheets (Open Artifact)",
          other: "Code, diffs & markdown preview",
        },
        {
          label: "Local structured data (Base)",
          bottega: "Built-in Base with 6 views shared across Agents",
          other: "Not built in",
        },
        {
          label: "Telemetry & analytics",
          bottega: "Zero tracking code—removed from desktop, web & mobile",
          other: "Includes product analytics, connection traces & mobile crash reports",
        },
        {
          label: "Upstream feature speed",
          bottega: "Follows T3 engine updates on a regular sync cadence",
          other: "First to ship new T3 Code features",
        },
        {
          label: "License",
          bottega: "MIT core; bundled editors keep their own licenses",
          other: "Open source (MIT)",
        },
      ],
      differences: [
        {
          heading: "Zero telemetry by deletion, not by toggle",
          body: "Privacy is a hard line in Bottega. Product analytics, connection traces, and mobile crash reporting are deleted from the product codebase and verified by automated tests—so no flag or release build can turn them back on.",
        },
        {
          heading: "More than code and diffs",
          body: "T3 Code excels at repository work. Bottega keeps that coding engine and adds visual editors (Canvas, Docs, Slides, Sheets) plus Base, a local database that any Agent in the project can read and update across conversations.",
        },
        {
          heading: "Honest trade-off on release cadence",
          body: "Because Bottega tracks T3 Code’s upstream engine while maintaining its own UI, editors, and privacy guarantees, brand-new T3 Code coding features may arrive in Bottega a little later. For pure code-only workflows, T3 Code remains an excellent choice.",
        },
      ],
      faq: [
        {
          question: "Is Bottega built on T3 Code?",
          answer:
            "Yes. Bottega is an open-source hard fork of T3 Code. We credit T3 Code openly on our Special Thanks page and regularly sync engine fixes and improvements.",
        },
        {
          question: "Will my existing Agent CLI accounts work in Bottega?",
          answer:
            "Yes. Just like T3 Code, Bottega runs your locally installed CLIs (Codex, Claude Code, OpenCode, etc.) using your own accounts or API keys.",
        },
        {
          question: "Does Bottega share data with my T3 Code installation?",
          answer:
            "No. Bottega uses its own home directory (~/.bottega) and separate settings, so you can try Bottega without touching your T3 Code setup.",
        },
      ],
    },
    "codex-app": {
      competitor: "Codex App",
      navLabel: "vs Codex App",
      metaTitle: "Bottega vs Codex App: Multi-Agent Local Workspace",
      metaDescription:
        "Comparing Bottega vs Codex App? Run the official Codex CLI alongside Claude Code, Kimi Code, and OpenCode with local Base data and visual editors.",
      tag: "Multi-Agent · Codex CLI + Claude, Kimi & OpenCode",
      cardSummary:
        "Run the official Codex CLI with your OpenAI plan—and switch to Claude Code, Kimi, or OpenCode without leaving your workspace.",
      title: "Bottega vs Codex App",
      deck: "Codex App is built around OpenAI’s Codex experience. Bottega lets you run the official Codex CLI with your existing plan—right next to Claude Code, Kimi Code, OpenCode, and local visual editors.",
      chooseBottega: [
        "You use Codex alongside Claude Code, Kimi Code, or OpenCode and want one consistent workspace instead of juggling separate apps.",
        "You want cross-Agent handoffs—designing with Claude in Canvas and handing implementation to Codex in the same Chat.",
        "You want an open-source desktop workspace with local Base data, Docs/Slides/Sheets editors, and zero telemetry.",
      ],
      chooseOther: [
        "You work exclusively with OpenAI’s Codex ecosystem and never switch to other coding Agents.",
        "You prefer OpenAI’s first-party desktop client and cloud-integrated Codex workflows.",
        "You do not need built-in visual editors (Canvas, Slides, Sheets) or a local structured Base.",
      ],
      matrix: [
        {
          label: "Codex support",
          bottega: "Official Codex CLI with your account, models & approvals",
          other: "First-party OpenAI Codex integration",
        },
        {
          label: "Other AI Agents",
          bottega: "Claude Code, Kimi Code, OpenCode, Cursor, Pi & local ACP",
          other: "Focused on OpenAI Codex",
        },
        {
          label: "Cross-Agent handoff",
          bottega: "Delegate subtasks across different Agents in one Chat",
          other: "Single-vendor ecosystem",
        },
        {
          label: "Visual editors beside Chat",
          bottega: "Canvas, Docs, Slides & Sheets right next to the thread",
          other: "Code & diff focused",
        },
        {
          label: "Local structured data",
          bottega: "Built-in Base shared across Chats and Agents",
          other: "Not built in",
        },
        {
          label: "Mobile remote control",
          bottega: "Bottega Connect on iOS & Android (incl. foldables)",
          other: "Vendor-specific options",
        },
        {
          label: "Open source & telemetry",
          bottega: "MIT core, zero tracking code",
          other: "Closed source",
        },
      ],
      differences: [
        {
          heading: "Official Codex CLI, never locked to one vendor",
          body: "Bottega does not wrap Codex in a watered-down proxy—it runs the official Codex CLI with your own login, models, and approval rules. When another model is better at UI design or review, you switch Agents in the same sidebar.",
        },
        {
          heading: "Design, preview, and point at changes",
          body: "Instead of reviewing UI changes only as code diffs, Bottega puts Canvas artboards, iOS/Android simulators, and a built-in browser panel right beside your Chat so you can click an element and tell Codex exactly what to fix.",
        },
        {
          heading: "Local files, open source, zero tracking",
          body: "Your Chats, project folders, and Base records stay as plain local files on your computer. Bottega’s first-party code is MIT-licensed and contains no analytics or telemetry code.",
        },
      ],
      faq: [
        {
          question: "Can I use my existing OpenAI / Codex subscription in Bottega?",
          answer:
            "Yes. Sign in once with the official Codex CLI and Bottega uses your existing plan directly—no extra subscription or markup.",
        },
        {
          question: "Can Codex and Claude Code work on the same project?",
          answer:
            "Yes. Every Agent in Bottega shares the same project folder and Base data, and you can hand tasks between Agents inside one conversation.",
        },
        {
          question: "Does Bottega support Codex approval rules?",
          answer:
            "Yes. Bottega uses Codex’s native approval modes so you can review actions step by step or let Codex’s reviewer handle routine approvals.",
        },
      ],
    },
    "claude-desktop": {
      competitor: "Claude Desktop",
      navLabel: "vs Claude Desktop",
      metaTitle: "Bottega vs Claude Desktop: Coding & Local Data",
      metaDescription:
        "Looking for a Claude Desktop alternative for coding and local work? Compare Bottega vs Claude Desktop on multi-agent support, local Base, and editors.",
      tag: "Local-first · Claude Code + Codex, Base & mobile control",
      cardSummary:
        "Use your local Claude Code subscription alongside Codex and OpenCode, with all Chats and data stored in your own folder.",
      title: "Bottega vs Claude Desktop",
      deck: "Claude Desktop is Anthropic’s polished home for Claude. Bottega is built for people who want Claude Code alongside other Agents, with every Chat, file, and Base table stored locally on their own machine.",
      chooseBottega: [
        "You want to run Claude Code alongside Codex, Kimi Code, and OpenCode in one workspace.",
        "You want all Chats, attachments, docs, and Base records saved as readable local files in a folder you control—not locked in a cloud account.",
        "You want to control the Agents running on your computer from your phone, with zero telemetry.",
      ],
      chooseOther: [
        "You only use Claude and want Anthropic’s official consumer chat experience, Projects, and hosted cloud history.",
        "You rely on Anthropic-hosted features or prefer not to install local Agent CLIs.",
        "You want an all-in-one cloud-synced assistant across devices without running a local workspace.",
      ],
      matrix: [
        {
          label: "Claude support",
          bottega: "Local Claude Code CLI with your existing subscription",
          other: "Official Anthropic desktop app & cloud Claude",
        },
        {
          label: "Other AI Agents",
          bottega: "Codex, Kimi Code, OpenCode, Cursor, Pi & local ACP",
          other: "Claude only",
        },
        {
          label: "Where Chats & data live",
          bottega: "Plain local files in a folder you choose; copy to back up",
          other: "Primarily stored in Anthropic’s cloud",
        },
        {
          label: "Visual editors beside Chat",
          bottega: "Editable Canvas, Docs, Slides, Sheets & local Base",
          other: "Artifacts preview in chat",
        },
        {
          label: "App preview & device testing",
          bottega: "Canvas, iOS/Android simulator & built-in browser feedback",
          other: "Not built in as a coding workspace",
        },
        {
          label: "Sync & remote control",
          bottega: "Optional remote control from your phone with Bottega Connect",
          other: "Cloud-synced via Anthropic account",
        },
        {
          label: "Open source & telemetry",
          bottega: "MIT core, zero tracking code",
          other: "Closed source",
        },
      ],
      differences: [
        {
          heading: "Your work stays in your folder, not one vendor’s cloud",
          body: "When you work in Bottega, Chats, docs, and Base tables live directly on your computer. Switching from Claude to Codex tomorrow never strands your history or project data.",
        },
        {
          heading: "Built for shipping apps, docs, and structured data",
          body: "Beyond chatting with Claude, Bottega pairs your local Claude Code CLI with editable Canvas screens, Docs, Slides, Sheets, Base tables, and simulator previews—all side by side.",
        },
        {
          heading: "Keep Claude Code’s official CLI and subscription",
          body: "Bottega runs the official Claude Code installed on your Mac with your subscription and models, and adds multi-agent handoffs and control from your phone.",
        },
      ],
      faq: [
        {
          question: "Can I use my existing Claude subscription in Bottega?",
          answer:
            "Yes. Sign in through the official Claude Code CLI on your computer and Bottega uses your existing Claude subscription directly.",
        },
        {
          question: "Does Bottega send my Claude messages through Bottega’s servers?",
          answer:
            "Claude Code connects directly to Anthropic from your computer. Bottega has no telemetry. If you use Bottega Connect, the connection between your devices is protected in transit. End-to-end encryption is coming soon.",
        },
        {
          question: "Can another Agent read data that Claude created in Base?",
          answer:
            "Yes. Base tables belong to your local project folder, so Codex, Kimi, or OpenCode can query and update the same records in later Chats.",
        },
      ],
    },
    cursor: {
      competitor: "Cursor",
      navLabel: "vs Cursor",
      metaTitle: "Bottega vs Cursor: Multi-Agent Workspace, No Markup",
      metaDescription:
        "Comparing Bottega vs Cursor? See how an Agent-first, open-source workspace with your own CLI plans differs from an AI code IDE—and how they pair.",
      tag: "Agent-first · Bring your own CLI plans, not another IDE",
      cardSummary:
        "Cursor is an AI code IDE. Bottega is an Agent-first workspace for running multiple CLIs, visual editors, and local data—with zero extra subscription.",
      title: "Bottega vs Cursor",
      deck: "Cursor is a full AI code editor built for writing code line by line. Bottega is an Agent-first workspace built for directing multiple Agents in parallel, editing visual outputs, and managing local data—and many developers use both.",
      chooseBottega: [
        "You want to direct Codex, Claude Code, Kimi Code, OpenCode, and Cursor Agent side by side using subscriptions you already pay for.",
        "Your work spans more than code files—you also want Canvas design boards, Docs, Slides, Sheets, and local Base tables beside Chat.",
        "You want an open-source workspace with zero telemetry and the option to control Agents on your Mac from your phone.",
      ],
      chooseOther: [
        "You want a full VS Code-based IDE with inline Tab autocomplete, debugger, extensions, and line-by-line editing.",
        "You prefer one bundled AI editor subscription instead of managing individual Agent CLIs.",
        "You spend most of your day hands-on inside source files rather than orchestrating parallel Agents.",
      ],
      matrix: [
        {
          label: "Product category",
          bottega: "Agent-first desktop workspace (pairs well with any IDE)",
          other: "Full AI code editor / IDE (VS Code fork)",
        },
        {
          label: "Pricing & subscriptions",
          bottega: "Free app; bring your existing Agent accounts or API keys",
          other: "Cursor subscription tiers & usage billing",
        },
        {
          label: "Inline code editing & Tab",
          bottega: "Focuses on Agent delegation, diffs & visual review",
          other: "Industry-leading Tab autocomplete & inline IDE edits",
        },
        {
          label: "Multi-Agent CLIs",
          bottega: "Official Codex, Claude Code, Kimi, OpenCode, Cursor & ACP",
          other: "Cursor’s built-in agent & model router",
        },
        {
          label: "Docs, Slides, Sheets & Base",
          bottega: "Built-in visual editors & local structured Base",
          other: "Code editor focused",
        },
        {
          label: "Mobile remote control",
          bottega: "Bottega Connect on iOS & Android",
          other: "Desktop IDE + web background agents",
        },
        {
          label: "Open source & telemetry",
          bottega: "MIT core, zero tracking code",
          other: "Closed source",
        },
      ],
      differences: [
        {
          heading: "Companion workspace, not just another code editor",
          body: "You do not have to give up Cursor to use Bottega. Keep Cursor for hands-on editing and Tab completion, and use Bottega to orchestrate Claude Code, Codex, Kimi, and OpenCode across projects—or even run Cursor’s agent inside Bottega.",
        },
        {
          heading: "Zero middleman markup on your AI plans",
          body: "Bottega is free and connects directly to each Agent’s official CLI with your own subscription. You never pay a second subscription just to get a clean desktop interface.",
        },
        {
          heading: "Built for visual review and non-code deliverables",
          body: "When an Agent designs screens, drafts a launch doc, builds a deck, or logs records into Base, Bottega lets you edit those artifacts beside the Chat instead of staring at raw files in an IDE.",
        },
      ],
      faq: [
        {
          question: "Can I use Bottega alongside Cursor?",
          answer:
            "Yes. Because Bottega works directly on your local project folders, you can orchestrate Agents in Bottega and open the same folder in Cursor whenever you want to edit code by hand.",
        },
        {
          question: "Does Bottega support Cursor’s CLI agent?",
          answer:
            "Yes. You can add Cursor under Settings › Providers alongside Codex, Claude Code, OpenCode, and ACP Agents.",
        },
        {
          question: "Does Bottega replace VS Code or Cursor’s Tab autocomplete?",
          answer:
            "No. Bottega is an Agent workspace, not a line-by-line code editor. If you rely heavily on Tab autocomplete and IDE extensions, keep your favorite editor open alongside Bottega.",
        },
      ],
    },
  },
} as const;
