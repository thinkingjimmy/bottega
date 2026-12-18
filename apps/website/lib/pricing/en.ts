/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the English pricing page catalog
 * [POS]: Canonical English baseline for /pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingEn: PricingCatalog = {
  metaTitle: "Pricing",
  metaDescription:
    "Use Bottega locally for free with all Agents, Apps, Base, and editors. Pay annually for Bottega Connect only when connecting other devices to your computers.",
  hero: {
    title: "Free on your computer. Annual plans for connecting devices.",
    description:
      "Every Agent, App, Base, and visual editor is free on your own computer. Pay only when you want your phone or another device to reach your computers through Bottega Connect.",
    note: "Includes a 7-day free trial for 3 computers. No card required. No auto-renewal.",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "Full Bottega desktop workspace on your own computer, with no subscription.",
      price: "$0",
      unit: "Free locally forever",
      features: [
        { text: "All Agents, Apps, Base, and visual editors", kind: "included" },
        { text: "Keep your existing Codex, Claude Code, and other Agent plans", kind: "included" },
        { text: "Workspace files stored on your computer, with zero telemetry", kind: "included" },
        { text: "Does not include Bottega Connect between devices", kind: "excluded" },
      ],
      cta: "Download desktop app",
      note: "Use locally without even signing in",
    },
    {
      id: "basic",
      name: "Basic",
      summary: "For one primary computer you want to reach from your phone or another device.",
      price: "$30",
      unit: "/ year · Pay once, use a year",
      features: [
        { text: "Everything in Free", kind: "included" },
        { text: "1 computer slot open for remote connections", kind: "highlight" },
        {
          text: "Unlimited phones, tablets, and other computers signed in to use it",
          kind: "included",
        },
        { text: "Move your slot to a new computer anytime", kind: "included" },
        { text: "No auto-renewal; Bottega reminds you before expiry", kind: "included" },
      ],
      cta: "Download desktop to start",
      note: "Sign in on desktop for a 7-day free trial, no card required",
    },
    {
      id: "pro",
      name: "Pro",
      badge: "Multi-computer",
      summary: "For moving between home, office, and dev machines with every computer reachable.",
      price: "$50",
      unit: "/ year · Pay once, use a year",
      features: [
        { text: "Everything in Free", kind: "included" },
        { text: "3 computer slots open for remote connections", kind: "highlight" },
        {
          text: "Reach all 3 computers from your phone and hand off work between them",
          kind: "included",
        },
        { text: "Reassign slots across your computers anytime", kind: "included" },
        { text: "Need more than 3 computers? Write to support@getbottega.app", kind: "included" },
      ],
      cta: "Download desktop to start",
      note: "Buy in desktop Bottega; your year starts after the trial ends",
    },
  ],
  billingBar: [
    "Payment methods: Card, Apple Pay, Google Pay, plus Alipay and WeChat Pay in Mainland China.",
    "Prices exclude tax. Orders are processed by Waffo, our Merchant of Record, who issues your receipt.",
  ],
  connect: {
    title: "What does a computer slot mean?",
    description:
      "Sign in with the same Bottega account and your devices connect across any network. A slot determines which computers accept incoming connections; phones and additional computers without a slot can still sign in and use them.",
    switcherLabel: "Switch Connect plan diagram",
    basicTab: "Basic · 1 slot",
    proTab: "Pro · 3 slots",
    clientsHeading: "Controlling devices (no slot needed)",
    hostsHeadingBasic: "Computers with a Connect slot (1 / 3)",
    hostsHeadingPro: "Computers with a Connect slot (3 / 3 active)",
    arrowInLabel: "Controlling devices connecting through Bottega Connect",
    arrowSlot1Label: "Bottega Connect linking to Home Mac Studio (Slot 1)",
    arrowSlot2Label: "Bottega Connect linking to Work MacBook Pro (Slot 2)",
    arrowSlot3Label: "Bottega Connect linking to Linux Dev Machine (Slot 3)",
    clientPhoneTitle: "Phone / iPad",
    clientPhoneNote: "Sign in on 5G or cafe Wi‑Fi to control",
    clientLaptopTitle: "Second laptop",
    clientLaptopNote: "No slot needed to reach your host computer",
    hubTitle: "Bottega Connect",
    hubSubtitle: "Same account, automatic link",
    hubCaption: "No VPN · No self-hosted server · Works on any network",
    slot1Title: "Home · Mac Studio",
    slot1Note: "Slot 1 · Accepts connections, runs local Agents",
    slot2EmptyTitle: "Slot 2 (unused)",
    slot2EmptyNote: "Upgrade to Pro to reach a 2nd computer",
    slot3EmptyTitle: "Slot 3 (unused)",
    slot3EmptyNote: "Upgrade to Pro to reach a 3rd computer",
    slot2ActiveTitle: "Office · MacBook Pro",
    slot2ActiveNote: "Slot 2 · Accepts connections and handoffs",
    slot3ActiveTitle: "Lab · Linux Workstation",
    slot3ActiveNote: "Slot 3 · Accepts connections for remote builds",
    footBasic:
      "Basic ($30/year): 1 primary computer accepts incoming connections while your phone and second laptop control it.",
    footPro:
      "Pro ($50/year): all 3 computers accept incoming connections from your phone and can hand off work to each other.",
    footTransfer: "Reassign your slot to a new computer anytime in Settings",
    takeaways: [
      {
        title: "Same rule on home Wi‑Fi and 5G",
        body: "Every connection between devices runs through Bottega Connect and requires a free trial or plan on any network.",
      },
      {
        title: "Local work never stops on expiry",
        body: "There is no auto-renewal. When a plan expires, Connect pauses while Bottega keeps working locally and stays signed in.",
      },
      {
        title: "Slots follow your account, not hardware",
        body: "Move a slot to a new computer anytime. Your old computer stays signed in and can still use the new one.",
      },
    ],
  },
  faq: {
    title: "Pricing FAQ",
    subtitle: "Every answer is expanded up front so you can scan everything at a glance.",
    filterLabel: "Filter FAQ by topic",
    allTab: "All",
    groups: [
      {
        id: "plans",
        title: "Plans and computers",
        items: [
          {
            question: "Do I have to pay to use Bottega?",
            answer:
              "No. Using Bottega on your own computer is free, including all Agents, Apps, Base, and editors. You only pay when you want other devices to connect to that computer.",
          },
          {
            question: "How is paying Bottega different from paying my Agents?",
            answer:
              "A Bottega Connect plan pays for the service that connects your devices. Subscriptions for Agents like Codex and Claude Code are separate and stay billed directly by their own providers.",
          },
          {
            question: "I have two computers. Which plan should I pick?",
            answer:
              "If your phone only needs to connect to one of them, Basic is enough. Your second computer can still stay signed in and use the first one. If your devices need to connect to both, pick Pro.",
          },
          {
            question: "Can I move my plan to a new computer?",
            answer:
              "Yes. Assign the slot in your plan to the new computer inside Bottega. Your old computer stays signed in and can still use the new one.",
          },
          {
            question: "Can I connect over home Wi‑Fi without a plan?",
            answer:
              "No. Every connection between devices requires either a free trial or a plan, on every network.",
          },
          {
            question: "I need more than 3 computers.",
            answer: "Write to support@getbottega.app and tell us how many computers you need.",
          },
        ],
      },
      {
        id: "trial",
        title: "Trial and renewal",
        items: [
          {
            question: "When does the free trial start?",
            answer:
              "It starts the moment you sign in to your Bottega account on a computer. The trial lasts 7 days, covers 3 computers, and requires no card. Signing in on mobile alone does not start the trial.",
          },
          {
            question: "What happens when the trial ends?",
            answer:
              "Two days before it ends, Bottega reminds you on desktop and mobile. If you have not bought a plan when the trial ends, Connect pauses: no device can reach your computers on any network. Bottega keeps working locally on every computer and stays signed in.",
          },
          {
            question: "What happens after I buy a plan?",
            answer:
              "Connect resumes automatically without signing in again. If you buy during the trial, your year starts when the trial ends, so you never lose trial days.",
          },
          {
            question: "What if I used multiple computers during the trial and then buy Basic?",
            answer:
              "You choose which computer keeps the slot. Your other computers stay signed in and can still use it.",
          },
          {
            question: "Will I be charged automatically next year?",
            answer:
              "No. Plans are pay once, use for a year. Bottega reminds you before expiration. If you do not renew, Connect pauses until you do.",
          },
        ],
      },
      {
        id: "payment",
        title: "Payment",
        items: [
          {
            question: "Where do I buy a plan?",
            answer: "Inside Bottega on your computer. The mobile app does not sell plans.",
          },
          {
            question: "What payment methods are supported?",
            answer:
              "Card, Apple Pay, or Google Pay. Buyers in Mainland China can also pay with Alipay and WeChat Pay.",
          },
          {
            question: "Are taxes included? Who is the seller?",
            answer:
              "Prices exclude tax. Checkout adds tax based on your country or region. Orders are processed by Waffo, our online reseller and the Merchant of Record for the transaction. Receipts are sent by Waffo.",
          },
          {
            question: "Can I get a refund?",
            answer:
              "No. Purchases are non-refundable. Please use the free trial to decide before buying.",
            refundLinkLabel: "View refund policy",
          },
        ],
      },
    ],
    contactTitle: "Still have questions?",
    contactDescription:
      "Ask about pricing, more than 3 computers, or receipts by sending us an email.",
    contactCta: "Write to support@getbottega.app",
  },
};
