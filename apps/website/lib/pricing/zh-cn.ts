/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the Simplified Chinese pricing page catalog with user-authored FAQ copy
 * [POS]: Simplified Chinese locale catalog for /zh-CN/pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingZhCN: PricingCatalog = {
  metaTitle: "Bottega 定价 — 本地免费使用与 Connect 方案",
  metaDescription:
    "在自己的电脑上免费使用 Bottega，包含全部 Agent、App、Base 和编辑器。需要跨设备连接时，选择 Bottega Connect 年度方案，付一次用一年，不自动扣款。",
  hero: {
    title: "本地免费使用，跨设备连接按年付费。",
    line1Before: "本地免费",
    line1After: "使用，",
    line2Before: "跨设备连接",
    line2After: "按年付费。",
    zeroKeyLabel: "永久本地免费",
    duoButtonLabel: "在 Basic 与 Pro 连接方案间切换高亮",
    description:
      "在你自己的电脑上，全部 Agent、App、Base 和编辑器全部免费。只有想让手机或其他设备使用你的电脑时，才需要 Bottega Connect。",
    note: "免费试用 7 天，最多 3 台电脑，不用绑卡，到期不自动扣款。",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "在自己电脑上完整使用 Bottega，不需要账号。",
      unit: "永久本地免费",
      features: [
        { text: "全部 Agent、App、Base 和可视化编辑器", kind: "included" },
        { text: "直接沿用 Codex、Claude Code 等已有订阅", kind: "included" },
        { text: "工作区文件存于本机，Bottega 零遥测", kind: "included" },
        { text: "不含 Bottega Connect 跨设备连接", kind: "excluded" },
      ],
      cta: "免费下载桌面端",
    },
    {
      id: "basic",
      name: "Basic",
      summary: "适合一台主力电脑，随时用手机或其他设备远程操作。",
      unit: "/ 年 · 付一次用一年",
      features: [
        { text: "包含 Free 全部本地功能", kind: "included" },
        { text: "1 台电脑打开远程控制", kind: "highlight" },
        { text: "不限手机、平板与额外笔记本登录操控", kind: "included" },
        { text: "随时更换电脑 · 到期不自动扣款", kind: "included" },
      ],
      cta: "下载桌面端开启试用",
    },
    {
      id: "pro",
      name: "Pro",
      summary: "家里、公司与开发机同时保持可连，随时跨机切换。",
      unit: "/ 年 · 付一次用一年",
      features: [
        { text: "包含 Basic 全部权益", kind: "included" },
        { text: "3 台电脑同时打开远程控制", kind: "highlight" },
        { text: "家里、公司与开发机之间顺畅交接任务", kind: "included" },
      ],
      cta: "下载桌面端开启试用",
    },
  ],
  whyWeCharge: {
    lead: "为什么开源软件还要收费？",
    body: "坦诚说明托管运维成本、长期维护投入，以及免费的替代选择。",
    cta: "阅读《为什么 Bottega 需要收费》",
  },
  connect: {
    title: "方案里的「几台电脑」怎么算？",
    description:
      "所有设备登录同一账号后自动组网。只有打开「远程控制」的电脑计入方案名额；手机、平板和未打开远程控制的电脑均可免费登录并操控它们。",
    switcherLabel: "切换方案连接示意",
    basicTab: "Basic · 1 台电脑",
    proTab: "Pro · 3 台电脑",
    clientsHeading: "用来控制的设备（不计入方案）",
    hostsHeadingBasic: "打开远程控制的电脑（1 / 3）",
    hostsHeadingPro: "打开远程控制的电脑（3 / 3）",
    arrowInLabel: "从发起操控的设备连入 Bottega Connect 中继",
    arrowSlot1Label: "Bottega Connect 连入家里 Mac Studio（第 1 台）",
    arrowSlot2Label: "Bottega Connect 连入公司 MacBook Pro（第 2 台）",
    arrowSlot3Label: "Bottega Connect 连入机房 Linux 开发机（第 3 台）",
    clientPhoneTitle: "手机 / 平板",
    clientPhoneNote: "5G 或咖啡馆 Wi‑Fi 登录操控",
    clientLaptopTitle: "第二台笔记本",
    clientLaptopNote: "不用打开远程控制，照样使用另一台电脑",
    clientUnlimitedTitle: "+ 不限台数",
    clientUnlimitedNote: "更多手机、平板或笔记本 · 无数量上限",
    hubTitle: "Bottega Connect",
    hubSubtitle: "同一账号自动组网",
    hubCaption: "免配 VPN · 免买服务器 · 任意网络直达",
    slot1Title: "家里 · Mac Studio",
    slot1Note: "远程控制已打开 · 本地跑 Agent",
    slot2EmptyTitle: "第 2 台（Basic 不包含）",
    slot2EmptyNote: "升级 Pro 解锁第 2 台可被连电脑",
    slot3EmptyTitle: "第 3 台（Basic 不包含）",
    slot3EmptyNote: "升级 Pro 解锁第 3 台可被连电脑",
    slot2ActiveTitle: "公司 · MacBook Pro",
    slot2ActiveNote: "远程控制已打开 · 可互相交接",
    slot3ActiveTitle: "机房 · Linux 开发机",
    slot3ActiveNote: "远程控制已打开 · 远程跑构建",
  },
  faq: {
    title: "关于定价的常见问题",
    subtitle: "全部答案直接展开，不用逐条点开查看。",
    filterLabel: "按主题查看 FAQ",
    allTab: "全部",
    groups: [
      {
        id: "plans",
        title: "方案和电脑",
        items: [
          {
            question: "使用 Bottega 一定要付费吗？",
            answer:
              "不用。在自己的电脑上使用 Bottega 是免费的，包括全部 Agent、App、Base 和编辑器。只有想让其他设备连到这台电脑时才需要付费。",
          },
          {
            question: "付给 Bottega 的钱和付给 Agent 的钱有什么区别？",
            answer:
              "Bottega Connect 的方案支付的是连接你各台设备的服务。Codex、Claude Code 等 Agent 的订阅是另一回事，你照常付给它们各自的提供方。",
          },
          {
            question: "我有两台电脑，该选哪个方案？",
            answer:
              "如果手机只需要连其中一台，Basic 就够了。第二台电脑仍然可以登录，并使用第一台。如果你的设备两台都要连，就选 Pro。",
          },
          {
            question: "方案可以换到新电脑上吗？",
            answer:
              "可以。在新电脑上打开远程控制就行。方案已满时，Bottega 会一步把它从旧电脑换过来。旧电脑保持登录，仍然可以使用新电脑。",
          },
          {
            question: "在家里的 Wi‑Fi 下，没有方案也能连吗？",
            answer: "不能。远程控制在任何网络下都需要免费试用或方案，设备在同一个 Wi‑Fi 下也一样。",
          },
          {
            question: "我需要 3 台以上的电脑。",
            answer: "写信到 support@getbottega.app，告诉我们你需要几台。",
          },
        ],
      },
      {
        id: "trial",
        title: "试用和续费",
        items: [
          {
            question: "免费试用从什么时候开始？",
            answer:
              "从账号里第一台电脑打开远程控制时开始。你第一次在电脑上登录 Bottega 账号时，远程控制会自动打开。试用 7 天，包含 3 台电脑，不用绑卡。只在手机上登录不会开始试用。",
          },
          {
            question: "试用结束时会发生什么？",
            answer:
              "结束前 2 天，Bottega 会在电脑和手机上提醒你。试用结束时还没有购买方案，远程控制就暂停：任何设备都连不到你的电脑，在任何网络下都一样。每台电脑上的 Bottega 照常使用，登录状态保留。",
          },
          {
            question: "购买方案之后会发生什么？",
            answer:
              "远程控制自动恢复，不用重新登录。这一年从付款那一刻起算，在试用期内购买也一样。",
          },
          {
            question: "试用期用了多台电脑，之后购买 Basic 会怎样？",
            answer: "付款前，你选择哪一台电脑保留远程控制。其余的电脑保持登录，仍然可以使用它。",
          },
          {
            question: "明年会自动扣款吗？",
            answer:
              "不会。方案是付一次、用一年。到期前 Bottega 会提醒你。不续费时，远程控制暂停，直到你续费。",
          },
        ],
      },
      {
        id: "payment",
        title: "付款",
        items: [
          {
            question: "在哪里购买方案？",
            answer: "在电脑上的 Bottega 里。手机 App 不出售方案。",
          },
          {
            question: "可以怎么付款？",
            answer: "银行卡、Apple Pay 或 Google Pay。中国大陆的买家还可以使用支付宝和微信支付。",
          },
          {
            question: "价格含税吗？卖方是谁？",
            answer:
              "价格不含税。付款页会按你所在的国家或地区加上税。付款由 Waffo Pancake 处理，它是这笔交易的卖方（seller of record）。收据由 Waffo Pancake 发送。",
          },
          {
            question: "可以退款吗？",
            answer: "不可以。购买后不退款，法律另有强制规定的除外。请先用免费试用来决定。",
            refundLinkLabel: "查看退款政策",
          },
        ],
      },
    ],
    contactTitle: "还有别的问题？",
    contactDescription: "关于定价、超过 3 台电脑或收据问题，直接发邮件联系我们。",
    contactCta: "写信到 support@getbottega.app",
  },
};
