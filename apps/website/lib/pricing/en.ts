/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the English pricing page catalog
 * [POS]: Canonical English baseline for /pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingEn: PricingCatalog = {
  metaTitle: "Bottega Pricing — Free Local App & Connect Plans",
  metaDescription:
    "Use Bottega locally for free with all Agents, Apps, Base, and editors. Pay annually for Bottega Connect only when connecting other devices to your computers.",
  hero: {
    title: "Free on your computer. Annual plans for connecting devices.",
    line1Before: "Free",
    line1After: "on your computer.",
    line2Before: "Annual plans for connecting",
    line2After: "devices.",
    zeroKeyLabel: "Free locally forever",
    duoButtonLabel: "Toggle highlighted Connect plan between Basic and Pro",
    description:
      "Every Agent, App, Base, and visual editor is free on your own computer. Pay only when you want your phone or another device to reach your computers through Bottega Connect.",
    note: "Includes a 7-day free trial for 3 computers. No card required. No auto-renewal.",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "Full desktop workspace on your computer. No account needed.",
      unit: "Free locally forever",
      features: [
        { text: "All Agents, Apps, Base, and visual editors", kind: "included" },
        { text: "Bring your existing Codex & Claude Code plans", kind: "included" },
        { text: "Local files on your disk, zero telemetry", kind: "included" },
        { text: "No Bottega Connect between devices", kind: "excluded" },
      ],
      cta: "Download desktop app",
    },
    {
      id: "basic",
      name: "Basic",
      summary: "Reach one primary computer from your phone or another device.",
      unit: "/ year · Pay once",
      features: [
        { text: "Everything in Free", kind: "included" },
        { text: "Remote control on 1 computer", kind: "highlight" },
        { text: "Unlimited phones, pads & laptops signed in", kind: "included" },
        { text: "Move to a new computer anytime · No auto-renewal", kind: "included" },
      ],
      cta: "Download desktop to start",
    },
    {
      id: "pro",
      name: "Pro",
      summary: "Keep home, office, and dev machines reachable all at once.",
      unit: "/ year · Pay once",
      features: [
        { text: "Everything in Basic", kind: "included" },
        { text: "Remote control on 3 computers at once", kind: "highlight" },
        { text: "Hand off threads across home, office & dev machines", kind: "included" },
      ],
      cta: "Download desktop to start",
    },
  ],
  whyWeCharge: {
    lead: "Why charge for open-source software?",
    body: "An honest look at hosting costs, ongoing work beyond T3 Code, and free options if you prefer not to pay.",
    cta: "Read Why We Charge",
  },
  connect: {
    title: "Which computers does a plan count?",
    description:
      "Sign in with the same Bottega account and your devices connect across any network. Only computers with Remote Control turned on count toward your plan; phones, pads, and extra laptops with remote control off can still sign in and use them for free.",
    switcherLabel: "Switch Connect plan diagram",
    basicTab: "Basic · 1 computer",
    proTab: "Pro · 3 computers",
    clientsHeading: "Controlling devices (not counted)",
    hostsHeadingBasic: "Computers with remote control on (1 / 3)",
    hostsHeadingPro: "Computers with remote control on (3 / 3)",
    arrowInLabel: "Controlling devices connecting through Bottega Connect",
    arrowSlot1Label: "Bottega Connect linking to Home Mac Studio (computer 1)",
    arrowSlot2Label: "Bottega Connect linking to Work MacBook Pro (computer 2)",
    arrowSlot3Label: "Bottega Connect linking to Linux Dev Machine (computer 3)",
    clientPhoneTitle: "Phone / Pad",
    clientPhoneNote: "Sign in on 5G or cafe Wi‑Fi to control",
    clientLaptopTitle: "Second laptop",
    clientLaptopNote: "Not counted; uses your other computer",
    clientUnlimitedTitle: "+ Unlimited devices",
    clientUnlimitedNote: "Extra phones, pads, or laptops · No limit",
    hubTitle: "Bottega Connect",
    hubSubtitle: "Same account, automatic link",
    hubCaption: "No VPN · No self-hosted server · Works on any network",
    slot1Title: "Home · Mac Studio",
    slot1Note: "Remote control on · Runs local Agents",
    slot2EmptyTitle: "Computer 2 (not in Basic)",
    slot2EmptyNote: "Upgrade to Pro to reach a 2nd computer",
    slot3EmptyTitle: "Computer 3 (not in Basic)",
    slot3EmptyNote: "Upgrade to Pro to reach a 3rd computer",
    slot2ActiveTitle: "Office · MacBook Pro",
    slot2ActiveNote: "Remote control on · Accepts handoffs",
    slot3ActiveTitle: "Lab · Linux Workstation",
    slot3ActiveNote: "Remote control on · Runs remote builds",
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
              "Yes. Turn remote control on at the new computer. If your plan is full, Bottega moves it from the old computer in one step. Your old computer stays signed in and can still use the new one.",
          },
          {
            question: "Can I connect over home Wi‑Fi without a plan?",
            answer:
              "No. Remote control requires either the free trial or a plan on every network, also on the same Wi‑Fi.",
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
              "It starts when the first computer of your account turns remote control on. That happens by itself the first time you sign in to your Bottega account on a computer. The trial lasts 7 days, covers 3 computers, and requires no card. Signing in on mobile alone does not start the trial.",
          },
          {
            question: "What happens when the trial ends?",
            answer:
              "Two days before it ends, Bottega reminds you on desktop and mobile. If you have not bought a plan when the trial ends, remote control pauses: no device can reach your computers on any network. Bottega keeps working locally on every computer and stays signed in.",
          },
          {
            question: "What happens after I buy a plan?",
            answer:
              "Remote control resumes automatically without signing in again. Your year starts at the moment of payment, also when you buy during the trial.",
          },
          {
            question: "What if I used multiple computers during the trial and then buy Basic?",
            answer:
              "Before you pay, you choose which computer keeps remote control on. Your other computers stay signed in and can still use it.",
          },
          {
            question: "Will I be charged automatically next year?",
            answer:
              "No. Plans are pay once, use for a year. Bottega reminds you before expiration. If you do not renew, remote control pauses until you do.",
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
              "Prices exclude tax. Checkout adds tax based on your country or region. Payments are processed by Waffo Pancake, which is the seller of record for the transaction. Waffo Pancake sends your receipt.",
          },
          {
            question: "Can I get a refund?",
            answer:
              "No. There are no refunds after purchase, except where the law requires one. Please use the free trial to decide before buying.",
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
