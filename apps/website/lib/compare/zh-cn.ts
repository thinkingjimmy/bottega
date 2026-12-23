/**
 * [INPUT]: Uses the English compare baseline and CompareCatalog parity type
 * [OUTPUT]: Exports the Simplified Chinese comparison hub and four competitor comparison pages
 * [POS]: Simplified Chinese translation for /zh-CN/compare/ and /zh-CN/compare/[slug]/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CompareCatalog } from "./types.ts";

export const compareZhCN = {
  hub: {
    metaTitle: "Bottega 对比 T3 Code、Codex、Claude 与 Cursor",
    metaDescription:
      "客观对比 Bottega 与 T3 Code、Codex App、Claude Desktop、Cursor 的核心差异：多 Agent 支持、可视化编辑器、本地 Base 数据与零遥测隐私。",
    eyebrow: "产品对比",
    title: "Bottega 与其他工具的对比。",
    introduction:
      "每款工具都有不同的取舍。这里如实说明 Bottega 擅长什么，以及在哪些场景下另一款工具可能更适合你。",
    readComparison: "查看对比",
    overviewTitle: "一目了然",
    overviewColumns: ["工具", "多 Agent 支持", "可视化编辑与数据", "遥测统计", "开源"],
    overviewRows: [
      {
        name: "Bottega",
        multiAgent: "Codex、Claude、Kimi、OpenCode 与 ACP",
        editors: "Canvas、文档、PPT、表格与 Base",
        telemetry: "无（已删除代码）",
        openSource: "核心代码 MIT",
      },
      {
        name: "T3 Code",
        multiAgent: "多 CLI Agent 工作台",
        editors: "专注代码与 Diff",
        telemetry: "包含分析与追踪",
        openSource: "开源",
      },
      {
        name: "Codex App",
        multiAgent: "专注 Codex / OpenAI",
        editors: "专注代码与对话",
        telemetry: "厂商托管",
        openSource: "闭源",
      },
      {
        name: "Claude Desktop",
        multiAgent: "专注 Claude",
        editors: "对话与 Artifact 预览",
        telemetry: "厂商托管",
        openSource: "闭源",
      },
      {
        name: "Cursor",
        multiAgent: "IDE 内置模型路由",
        editors: "完整代码 IDE",
        telemetry: "厂商托管",
        openSource: "闭源",
      },
    ],
    ctaTitle: "直接用你已有的订阅体验 Bottega。",
    ctaBody:
      "下载 Apple 芯片 Mac 版，在一个本地工作台里同时运行 Codex、Claude Code、Kimi Code 和 OpenCode。",
  },
  ui: {
    breadcrumb: "对比",
    sidebarLabel: "产品对比",
    allComparisons: "全部对比",
    onThisPage: "本页内容",
    updated: "更新于 2026-11-29",
    methodology: "基于各产品公开资料与 Bottega 当前已发布能力整理。",
    sectionSummary: "快速结论",
    sectionDesign: "设计体验的区别",
    designExperienceBody:
      "Bottega 沿用 T3 Code 的底层引擎，但独立打磨桌面与移动端界面。我们在「设计手记」里用对照演示记录了其中一些设计取舍。",
    readDesignNotes: "查看设计手记",
    sectionMatrix: "功能对比",
    sectionDifferences: "核心差异",
    sectionFaq: "常见问题",
    chooseBottega: "以下情况更适合选 Bottega",
    chooseOther: "以下情况更适合选 {name}",
    dimension: "对比项",
    bottega: "Bottega",
    ctaTitle: "准备好试试 Bottega 了吗？",
    ctaBody: "沿用你已有的 Agent 账号与订阅，所有文件和数据留在本地。",
    exploreAgents: "了解 Agents",
    exploreBase: "了解 Base",
  },
  pages: {
    "t3-code": {
      competitor: "T3 Code",
      navLabel: "对比 T3 Code",
      metaTitle: "Bottega vs T3 Code：本地数据、编辑器与零遥测",
      metaDescription:
        "寻找 T3 Code 替代方案？全面对比 Bottega 与 T3 Code：内置 Canvas/文档/PPT/表格编辑器、本地 Base 共享数据、隐私与零遥测差异。",
      tag: "上游分支 · 编辑器、Base 与零遥测",
      cardSummary:
        "Bottega 基于 T3 Code 开源底座演进，新增可视化编辑器、多 Agent 共享的本地 Base 数据，并彻底移除遥测代码。",
      title: "Bottega 对比 T3 Code",
      deck: "Bottega 是 T3 Code 的硬分支。如果你喜欢 T3 Code 的多 Agent 写代码能力，但还需要可视化编辑器、本地结构化数据以及彻底的零遥测，以下是两者的如实对比。",
      chooseBottega: [
        "你重视零遥测：Bottega 不是“默认关闭”统计，而是把产品分析、连接追踪和崩溃上报代码从仓库里彻底删除。",
        "你希望在对话旁直接编辑 Canvas、文档、PPT、表格和 Base，而不止看代码和 Diff。",
        "你希望项目里沉淀下来的结构化数据能留在本地 Base 中，换哪个 Agent 都能接着用。",
      ],
      chooseOther: [
        "你希望第一时间用上 T3 Code 上游发布的最新功能（Bottega 同步上游引擎会略晚一些）。",
        "你只在已有代码仓库里写代码，偏好纯粹的代码与 Diff 界面，不需要 Base 或文档/画布编辑器。",
        "你希望直接使用 T3 团队官方发布的版本。",
      ],
      matrix: [
        {
          label: "底层架构",
          bottega: "基于 T3 Code 编排与运行时硬分支",
          other: "上游原版项目",
        },
        {
          label: "多 Agent CLI",
          bottega: "Codex、Claude Code、Kimi、OpenCode、ACP 等",
          other: "Codex、Claude Code、Cursor、OpenCode 等",
        },
        {
          label: "对话旁可视化编辑",
          bottega: "内置 Canvas、文档、PPT、电子表格（Open Artifact）",
          other: "专注代码、Diff 与 Markdown 预览",
        },
        {
          label: "本地结构化数据（Base）",
          bottega: "内置 6 种视图的 Base，多 Agent 共享读写",
          other: "未内置",
        },
        {
          label: "遥测与统计",
          bottega: "零追踪代码（桌面、网页与手机端均已移除）",
          other: "包含产品分析、连接追踪与手机端崩溃上报",
        },
        {
          label: "上游更新节奏",
          bottega: "定期同步 T3 引擎修复与改进",
          other: "第一时间获得 T3 Code 新功能",
        },
        {
          label: "开源许可",
          bottega: "自研核心 MIT；内置编辑器保留各自许可",
          other: "开源（MIT）",
        },
      ],
      differences: [
        {
          heading: "不是关闭开关，而是彻底删除遥测代码",
          body: "隐私是 Bottega 明确坚守的边界。产品分析、连接追踪与移动端崩溃上报均已从产品代码库中移除，并由自动化测试守卫，不存在任何开关或环境变量可以重新开启。",
        },
        {
          heading: "工作产出不止停留在代码和 Diff",
          body: "T3 Code 非常擅长代码仓库开发。Bottega 在保留同一套编程引擎的基础上，引入了 Canvas、文档、PPT、表格等编辑器，以及跨对话复用的本地数据库 Base，让方案、设计与数据都能沉淀下来。",
        },
        {
          heading: "关于同步节奏的如实说明",
          body: "因为 Bottega 在跟随上游引擎的同时维护自己的界面、编辑器和隐私边界，上游刚发布的新写代码功能通常会稍晚同步到 Bottega。如果你只需要纯粹的代码工作台，T3 Code 依然是非常优秀的选择。",
        },
      ],
      faq: [
        {
          question: "Bottega 是基于 T3 Code 做的吗？",
          answer:
            "是的。Bottega 是 T3 Code 的开源硬分支，我们在「特别感谢」页面明确致谢 T3 Code，并持续同步上游引擎修复与改进。",
        },
        {
          question: "原来在 T3 Code 里用的 Agent 账号能直接用吗？",
          answer:
            "可以。和 T3 Code 一样，Bottega 直接调用本机已安装的官方 CLI（Codex、Claude Code、OpenCode 等），沿用你的已有账号或 API Key。",
        },
        {
          question: "安装 Bottega 会影响我现有的 T3 Code 数据吗？",
          answer:
            "不会。Bottega 使用独立的数据目录（~/.bottega）和配置，可以放心并行体验，不会改动 T3 Code 的数据。",
        },
      ],
    },
    "codex-app": {
      competitor: "Codex App",
      navLabel: "对比 Codex App",
      metaTitle: "Bottega vs Codex App：多 Agent 本地工作台",
      metaDescription:
        "对比 Bottega 与 OpenAI Codex App：在沿用官方 Codex CLI 与订阅的同时，并排使用 Claude Code、Kimi Code、OpenCode，并获得本地 Base 数据与零遥测。",
      tag: "多 Agent · 官方 Codex CLI + Claude、Kimi 与 OpenCode",
      cardSummary:
        "用你已有的 OpenAI 订阅运行官方 Codex CLI，同时无缝切换 Claude Code、Kimi 和 OpenCode。",
      title: "Bottega 对比 Codex App",
      deck: "Codex App 围绕 OpenAI 的 Codex 体验打造。Bottega 让你直接用官方 Codex CLI 和已有订阅，同时在同一个工作台里并排运行 Claude Code、Kimi Code、OpenCode 以及可视化编辑器。",
      chooseBottega: [
        "你同时用 Codex 和 Claude Code、Kimi Code、OpenCode，希望在一个工作台里统一管理，不再来回切窗口。",
        "你希望不同 Agent 协同分工——例如让 Claude 在 Canvas 做设计，再交给 Codex 实现、Kimi 检查移动端。",
        "你希望拥有开源代码、本地 Base 数据、文档/PPT/表格编辑器以及彻底的零遥测。",
      ],
      chooseOther: [
        "你只使用 OpenAI Codex 生态，几乎不会切换到其他家 Agent。",
        "你更偏好 OpenAI 官方出品的桌面客户端及云端一体化流程。",
        "你不需要内置画布、PPT/表格编辑器或本地结构化数据库 Base。",
      ],
      matrix: [
        {
          label: "Codex 支持",
          bottega: "官方 Codex CLI，沿用账号、模型与原生审批",
          other: "OpenAI 官方原生 Codex 客户端",
        },
        {
          label: "其他 AI Agent",
          bottega: "Claude Code、Kimi Code、OpenCode、Cursor、Pi 与本地 ACP",
          other: "专注 OpenAI Codex",
        },
        {
          label: "跨 Agent 协作交接",
          bottega: "同一个对话内把子任务分派给不同 Agent",
          other: "单一厂商生态",
        },
        {
          label: "对话旁可视化编辑",
          bottega: "内置 Canvas、文档、PPT 与电子表格",
          other: "专注代码与 Diff",
        },
        {
          label: "本地结构化数据",
          bottega: "内置 Base，所有对话与 Agent 共享读写",
          other: "未内置",
        },
        {
          label: "手机远程控制",
          bottega: "通过 Bottega Connect 在 iOS 与 Android 上使用（含折叠屏）",
          other: "依赖厂商自身方案",
        },
        {
          label: "开源与遥测",
          bottega: "核心代码 MIT，零追踪代码",
          other: "闭源",
        },
      ],
      differences: [
        {
          heading: "调用官方 Codex CLI，同时不被单一厂商锁定",
          body: "Bottega 不会套一层阉割代理，而是直接运行你本机的官方 Codex CLI，保留完整模型和审批规则；当另一个模型更擅长设计或评审时，在同一个侧栏切过去就能接着干。",
        },
        {
          heading: "设计、预览、指哪改哪",
          body: "改界面不再只能对着 Diff 盲猜。Bottega 把设计画布、iOS/Android 模拟器和内置浏览器直接放到对话旁边，点选页面上的任意元素就能告诉 Codex 改哪里。",
        },
        {
          heading: "数据留在本机，源码可审计",
          body: "所有对话、项目文件和 Base 数据表都以普通文件保存在你的电脑里。Bottega 核心代码采用 MIT 开源许可，不含任何统计和追踪代码。",
        },
      ],
      faq: [
        {
          question: "可以直接用我已有的 OpenAI / Codex 订阅吗？",
          answer: "可以。在本地通过官方 Codex CLI 登录后，Bottega 直接沿用你的订阅，不收额外费用。",
        },
        {
          question: "Codex 和 Claude Code 能在同一个项目里协作吗？",
          answer:
            "可以。它们共享同一个项目文件夹与 Base 数据，也可以在同一个对话中互相交接子任务。",
        },
        {
          question: "Bottega 支持 Codex 的权限审批模式吗？",
          answer: "支持。Bottega 对接 Codex 原生审批机制，你可以逐项确认，也可以使用自动审核模式。",
        },
      ],
    },
    "claude-desktop": {
      competitor: "Claude Desktop",
      navLabel: "对比 Claude Desktop",
      metaTitle: "Bottega vs Claude Desktop：开发与本地数据",
      metaDescription:
        "寻找适合开发与本地数据沉淀的 Claude Desktop 替代品？对比 Bottega 与 Claude Desktop：多 Agent 支持、本地文件夹存储、可视化编辑与手机遥控。",
      tag: "本地优先 · Claude Code + Codex、Base 与手机遥控",
      cardSummary:
        "在本地运行官方 Claude Code，同时并排使用 Codex 与 OpenCode，所有对话与数据存在你自己的文件夹里。",
      title: "Bottega 对比 Claude Desktop",
      deck: "Claude Desktop 是 Anthropic 官方打造的 Claude 桌面端。Bottega 则面向希望把 Claude Code 与其他 Agent 放在一起用，并把所有对话、文档和数据真正留在本地电脑的人。",
      chooseBottega: [
        "你希望把 Claude Code 和 Codex、Kimi Code、OpenCode 放在同一个工作台里并排使用。",
        "你希望对话、附件、文档和 Base 数据表都以可读文件保存在本地文件夹，而非绑在某家云端账号里。",
        "你需要一个无遥测的本地工作环境，还能用手机操控电脑上的 Agent。",
      ],
      chooseOther: [
        "你只用 Claude，且偏好 Anthropic 官方的通用聊天界面与云端同步记录。",
        "你依赖 Anthropic 云端托管功能，不想在本地安装命令行 Agent CLI。",
        "你更希望开箱即用的云端助手，而不是本地项目文件夹驱动的工作台。",
      ],
      matrix: [
        {
          label: "Claude 支持",
          bottega: "本地官方 Claude Code CLI，沿用已有订阅",
          other: "Anthropic 官方桌面客户端与云端 Claude",
        },
        {
          label: "其他 AI Agent",
          bottega: "Codex、Kimi Code、OpenCode、Cursor、Pi 与本地 ACP",
          other: "仅支持 Claude",
        },
        {
          label: "对话与数据存放位置",
          bottega: "你指定的本地文件夹，复制即可备份",
          other: "主要存储在 Anthropic 云端",
        },
        {
          label: "对话旁可视化编辑",
          bottega: "可编辑 Canvas、文档、PPT、表格与本地 Base",
          other: "对话内 Artifact 预览",
        },
        {
          label: "应用预览与调试",
          bottega: "画布、iOS/Android 模拟器与浏览器点选反馈",
          other: "非专业多端开发工作台",
        },
        {
          label: "跨设备同步与控制",
          bottega: "可选，通过 Bottega Connect 用手机远程控制",
          other: "通过 Anthropic 账号云同步",
        },
        {
          label: "开源与遥测",
          bottega: "核心代码 MIT，零追踪代码",
          other: "闭源",
        },
      ],
      differences: [
        {
          heading: "资料留在你的文件夹，不绑定任何一家云端",
          body: "在 Bottega 里，对话、文档和 Base 数据表全部落在你的本机文件夹里。哪天想从 Claude 换到 Codex，历史记录和项目数据依然完整可用。",
        },
        {
          heading: "不止聊天，从设计、文档到应用一体完成",
          body: "Bottega 把本地 Claude Code CLI 与可编辑的画布、文档、PPT、表格、Base 和手机模拟器结合在同一个窗口里，让产出可以直接修改和复用。",
        },
        {
          heading: "保留官方 Claude Code 体验与订阅",
          body: "使用你现有的订阅，直接运行电脑上安装的官方 Claude Code。Bottega 还支持多 Agent 交接和手机遥控。",
        },
      ],
      faq: [
        {
          question: "可以用我已有的 Claude 订阅吗？",
          answer:
            "可以。在本地登录官方 Claude Code CLI 后，Bottega 直接沿用你的 Claude 订阅，无需额外付费。",
        },
        {
          question: "我和 Claude 的对话会经过 Bottega 的服务器吗？",
          answer:
            "Claude Code 从你的电脑直连 Anthropic。Bottega 无遥测。Bottega Connect 会保护设备之间传输的数据。端到端加密即将推出。",
        },
        {
          question: "Claude 写进 Base 的数据，别的 Agent 能读到吗？",
          answer:
            "可以。Base 数据保存在你的本地项目目录里，Codex、Kimi 或 OpenCode 在后续对话中都能直接读写。",
        },
      ],
    },
    cursor: {
      competitor: "Cursor",
      navLabel: "对比 Cursor",
      metaTitle: "Bottega vs Cursor：无加价多 Agent 工作台",
      metaDescription:
        "对比 Bottega 与 Cursor：了解 Agent 优先的开源桌面工作台与 AI 代码 IDE 的核心区别，以及如何配合使用，不花冤枉钱重复订阅。",
      tag: "Agent 优先 · 用你已有的 CLI 订阅，而非再装一个 IDE",
      cardSummary:
        "Cursor 是 AI 代码编辑器，Bottega 是多 Agent 编排、可视化编辑与本地数据工作台——两者既可取舍，也能配合使用。",
      title: "Bottega 对比 Cursor",
      deck: "Cursor 是面向逐行写代码的 AI IDE；Bottega 是面向并行指挥多个 Agent、编辑设计/文档与沉淀本地数据的工作台——很多开发者会把两者配合使用。",
      chooseBottega: [
        "你希望用已有的订阅并排指挥 Codex、Claude Code、Kimi Code、OpenCode（甚至 Cursor Agent），不用再多买一份套餐。",
        "你的工作不止写代码，还需要在对话旁做设计画布、文档、PPT、表格和本地 Base 数据。",
        "你需要开源、无遥测的桌面工作台，也想在外出时用手机操控电脑上的 Agent。",
      ],
      chooseOther: [
        "你需要完整的 VS Code 生态 IDE，包括行内 Tab 自动补全、断点调试和各类插件。",
        "你更偏好一份打包订阅解决所有模型调用，不想分别管理多个 Agent CLI。",
        "你大部分时间都亲手在源码文件里逐行编辑，而不是以调度多个 Agent 为主。",
      ],
      matrix: [
        {
          label: "产品定位",
          bottega: "Agent 优先的桌面工作台（可配合任意 IDE）",
          other: "完整 AI 代码编辑器 / IDE（基于 VS Code）",
        },
        {
          label: "付费方式",
          bottega: "应用免费，直接用你已有的 Agent 订阅或 API Key",
          other: "Cursor 分级订阅与用量计费",
        },
        {
          label: "行内编辑与 Tab 补全",
          bottega: "专注 Agent 分工、Diff 审阅与可视化反馈",
          other: "业界领先的 Tab 补全与行内编辑体验",
        },
        {
          label: "多 Agent CLI 支持",
          bottega: "官方 Codex、Claude Code、Kimi、OpenCode、Cursor 与 ACP",
          other: "Cursor 内置 Agent 与模型路由",
        },
        {
          label: "文档、PPT、表格与 Base",
          bottega: "内置可视化编辑器与本地共享数据库 Base",
          other: "专注代码编辑",
        },
        {
          label: "手机远程控制",
          bottega: "通过 Bottega Connect 在 iOS 与 Android 上使用",
          other: "桌面 IDE + 网页端后台 Agent",
        },
        {
          label: "开源与遥测",
          bottega: "核心代码 MIT，零追踪代码",
          other: "闭源",
        },
      ],
      differences: [
        {
          heading: "与 IDE 互补，而非强迫二选一",
          body: "用 Bottega 不意味着放弃 Cursor。你可以保留 Cursor 做精细改代码和 Tab 补全，同时用 Bottega 跨项目调度 Claude Code、Codex、Kimi 和 OpenCode，甚至在 Bottega 里直接接入 Cursor Agent。",
        },
        {
          heading: "没有中间加价，用你原本的订阅",
          body: "Bottega 软件本身免费，直接连接各家 Agent 的官方 CLI。你不必为了一个好用的桌面界面再多付一份订阅费。",
        },
        {
          heading: "更适合可视化评审与非代码产出",
          body: "当 Agent 帮你画界面、写方案、做 PPT 或往 Base 记数据时，Bottega 让你在对话旁边直接看、直接改，不用在代码编辑器里翻原始文件。",
        },
      ],
      faq: [
        {
          question: "Bottega 可以和 Cursor 一起用吗？",
          answer:
            "完全可以。Bottega 直接读写你本机的项目文件夹，你可以用 Bottega 调度多个 Agent，需要亲手改代码时随时在 Cursor 里打开同一个目录。",
        },
        {
          question: "Bottega 支持接入 Cursor 的 CLI Agent 吗？",
          answer:
            "支持。你可以在「设置 › 智能体提供方」中添加 Cursor，与 Codex、Claude Code、OpenCode 并排使用。",
        },
        {
          question: "Bottega 会替代 Cursor 的 Tab 代码补全吗？",
          answer:
            "不会。Bottega 是 Agent 工作台而不是逐行代码编辑器；如果你高频使用 Tab 补全和 IDE 插件，把两者搭配起来体验最好。",
        },
      ],
    },
  },
} satisfies CompareCatalog;
