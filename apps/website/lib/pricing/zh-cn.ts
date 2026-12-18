/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the Simplified Chinese pricing page catalog with verbatim user-authored FAQ copy
 * [POS]: Simplified Chinese locale catalog for /zh-CN/pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingZhCN: PricingCatalog = {
  metaTitle: "定价",
  metaDescription:
    "在自己的电脑上免费使用 Bottega，包含全部 Agent、App、Base 和编辑器。需要跨设备连接时，选择 Bottega Connect 年度方案，付一次用一年，不自动扣款。",
  hero: {
    title: "本地免费使用，跨设备连接按年付费。",
    description:
      "在你自己的电脑上，全部 Agent、App、Base 和编辑器全部免费。只有想让手机或其他设备跨网络连回电脑时，才需要 Bottega Connect。",
    note: "试用含 3 台电脑名额，不用绑卡，到期不自动扣款。",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "在自己电脑上完整使用 Bottega，无需订阅。",
      price: "$0",
      unit: "永久本地免费",
      features: [
        { text: "全部 Agent、App、Base 和可视化编辑器", kind: "included" },
        { text: "直接沿用 Codex、Claude Code 等已有订阅", kind: "included" },
        { text: "工作区文件存于本机，Bottega 零遥测", kind: "included" },
        { text: "不含 Bottega Connect 跨设备连接", kind: "excluded" },
      ],
      cta: "免费下载桌面端",
      note: "不登录账号也能一直用",
    },
    {
      id: "basic",
      name: "Basic",
      summary: "适合有一台主力电脑，希望随时用手机或其他设备远程操作。",
      price: "$30",
      unit: "/ 年 · 付一次用一年",
      features: [
        { text: "包含 Free 全部本地功能", kind: "included" },
        { text: "1 台电脑名额可被远程连接", kind: "highlight" },
        { text: "不限手机、平板与其他电脑登录操控", kind: "included" },
        { text: "换新电脑时可随时转移名额", kind: "included" },
        { text: "不自动扣款，到期前在电脑与手机提醒", kind: "included" },
      ],
      cta: "下载桌面端开启试用",
      note: "在电脑端登录即享 7 天免费试用，无需绑卡",
    },
    {
      id: "pro",
      name: "Pro",
      badge: "多机推荐",
      summary: "适合在家里、公司与开发机之间来回切换，所有电脑随时可连。",
      price: "$50",
      unit: "/ 年 · 付一次用一年",
      features: [
        { text: "包含 Free 全部本地功能", kind: "included" },
        { text: "3 台电脑名额同时可被远程连接", kind: "highlight" },
        { text: "手机任意直连全部 3 台电脑，电脑之间互相交接任务", kind: "included" },
        { text: "名额可随时在设备间重新分配", kind: "included" },
        { text: "需要 3 台以上？写信至 support@getbottega.app", kind: "included" },
      ],
      cta: "下载桌面端开启试用",
      note: "在电脑端 Bottega 购买；试用期内购买从试用结束后起算",
    },
  ],
  billingBar: [
    "付款方式：银行卡、Apple Pay、Google Pay，中国大陆另支持支付宝与微信支付。",
    "价格不含税，订单由线上经销商 Waffo 处理并开具收据。",
  ],
  connect: {
    title: "一台电脑的「名额」是什么意思？",
    description:
      "所有设备登录同一账号后自动组网。名额决定「哪几台电脑开放连入」；无名额的手机和另一台电脑仍可发起操控。",
    switcherLabel: "切换方案连接示意",
    basicTab: "Basic · 1 台名额",
    proTab: "Pro · 3 台名额",
    clientsHeading: "发起操控的设备（不占名额）",
    hostsHeadingBasic: "持有连接名额的电脑（1 / 3）",
    hostsHeadingPro: "持有连接名额的电脑（3 / 3 全开）",
    arrowInLabel: "从发起操控的设备连入 Bottega Connect 中继",
    arrowSlot1Label: "Bottega Connect 连入家里 Mac Studio 名额 1",
    arrowSlot2Label: "Bottega Connect 连入公司 MacBook Pro 名额 2",
    arrowSlot3Label: "Bottega Connect 连入机房 Linux 开发机 名额 3",
    clientPhoneTitle: "随身手机 / iPad",
    clientPhoneNote: "5G 或咖啡馆 Wi‑Fi 登录操控",
    clientLaptopTitle: "第二台笔记本",
    clientLaptopNote: "无名额也可登录操控已获名额的主机",
    hubTitle: "Bottega Connect",
    hubSubtitle: "同一账号自动组网",
    hubCaption: "免配 VPN · 免买服务器 · 任意网络直达",
    slot1Title: "家里 · Mac Studio",
    slot1Note: "名额 1 · 允许外部连入，本地跑 Agent",
    slot2EmptyTitle: "名额 2（空置）",
    slot2EmptyNote: "升级 Pro 解锁第 2 台可被连电脑",
    slot3EmptyTitle: "名额 3（空置）",
    slot3EmptyNote: "升级 Pro 解锁第 3 台可被连电脑",
    slot2ActiveTitle: "公司 · MacBook Pro",
    slot2ActiveNote: "名额 2 · 允许外部连入，可互相交接",
    slot3ActiveTitle: "机房 · Linux 开发机",
    slot3ActiveNote: "名额 3 · 允许外部连入，远程跑构建",
    footBasic: "Basic（$30/年）：1 台主力电脑开放连入，随身手机与第二台笔记本随时操控它。",
    footPro:
      "Pro（$50/年）：3 台电脑全部开放连入，手机任意切换访问，三台电脑之间也可互相交接任务。",
    footTransfer: "换新电脑时可在设置中随时转移名额",
    takeaways: [
      {
        title: "不区分家里 Wi‑Fi 或 5G",
        body: "设备间的每次连接都统一走 Bottega Connect，家里和外出网络规则一致。",
      },
      {
        title: "到期暂停连接，本地照常使用",
        body: "不自动扣款；未续费仅暂停外部连入，本机工作与登录状态完整保留。",
      },
      {
        title: "名额跟账号走，不绑死硬件",
        body: "换新电脑时把名额给新机器即可，旧电脑保持登录，仍能远程操控新电脑。",
      },
    ],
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
              "可以。在 Bottega 里把方案里的名额给新电脑。旧电脑保持登录，仍然可以使用新电脑。",
          },
          {
            question: "在家里的 Wi‑Fi 下，没有方案也能连吗？",
            answer: "不能。设备之间的每一次连接都需要免费试用或方案，在任何网络下都一样。",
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
              "从你在电脑上登录 Bottega 账号的那一刻开始。试用 7 天，包含 3 台电脑，不用绑卡。只在手机上登录不会开始试用。",
          },
          {
            question: "试用结束时会发生什么？",
            answer:
              "结束前 2 天，Bottega 会在电脑和手机上提醒你。试用结束时还没有购买方案，Connect 就暂停：任何设备都连不到你的电脑，在任何网络下都一样。每台电脑上的 Bottega 照常使用，登录状态保留。",
          },
          {
            question: "购买方案之后会发生什么？",
            answer:
              "Connect 自动恢复，不用重新登录。在试用期内购买，这一年从试用结束时开始算，不损失试用的天数。",
          },
          {
            question: "试用期用了多台电脑，之后购买 Basic 会怎样？",
            answer: "你选择保留名额的那台电脑。其余的电脑保持登录，仍然可以使用它。",
          },
          {
            question: "明年会自动扣款吗？",
            answer:
              "不会。方案是付一次、用一年。到期前 Bottega 会提醒你。不续费时，Connect 暂停，直到你续费。",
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
              "价格不含税。付款页会按你所在的国家或地区加上税。订单由 Waffo 处理，它是我们的线上经销商，也是这笔交易的卖方（Merchant of Record）。收据由 Waffo 发送。",
          },
          {
            question: "可以退款吗？",
            answer: "不可以。购买后不退款。请先用免费试用来决定。",
            refundLinkLabel: "查看退款政策",
          },
        ],
      },
    ],
    contactTitle: "还有别的问题？",
    contactDescription: "关于定价、超过 3 台电脑名额或收据问题，直接发邮件联系我们。",
    contactCta: "写信到 support@getbottega.app",
  },
};
