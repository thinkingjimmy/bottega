/**
 * [INPUT]: Uses the English baseline and CatalogShape parity type
 * [OUTPUT]: Exports the complete Simplified Chinese website catalog, including interactive design comparisons
 * [POS]: Simplified Chinese translation of every visitor-visible website string
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CatalogShape } from "../catalog-shape.ts";
import type { en } from "./en.ts";

export const zhCN = {
  meta: {
    siteTitle: "Bottega — AI Agent 桌面工作台",
    siteDescription:
      "在一个桌面工作台里同时使用 Codex、Claude Code、Kimi Code 和 OpenCode。沿用你已有的订阅，构建应用，所有数据留在本地。",
    socialImageAlt: "Bottega：统一使用 Codex、Claude Code、Kimi Code 和 OpenCode 的桌面工作台",
  },
  language: { label: "语言", selected: "已选择" },
  theme: {
    toggle: "当前主题为{current}。切换到{next}。",
    auto: "跟随系统（{system}）",
    light: "浅色",
    dark: "深色",
  },
  nav: {
    menu: "网站导航",
    features: "功能",
    pricing: "定价",
    designNotes: "设计细节",
    designNotesCopy: "放大看一看，模型选择器里的细节。",
    compare: "Bottega 和其他工具有什么不同？",
    artwork: {
      ask: "输入问题",
      effort: "推理强度",
      high: "高",
      speed: "速度",
      fast: "快速",
    },
    blog: "博客",
    changelog: "更新日志",
  },
  designNotes: {
    metaDescription:
      "对比 Bottega 和 T3 Code 的模型选择、提示词暂存与图片叠放，以及 Bottega 和 Codex 在长对话里按天折叠找回提问的设计取舍。",
    introduction: "对照真实界面，记录 Bottega 每个顺手交互背后的取舍。",
    hero: {
      line1Before: "每天都用的",
      line1After: "小细节",
      line2Before: "为什么",
      line2After: "这样设计",
      sliderLabel: "切换推理强度档位",
      coversLabel: "展开或收起两张封面",
      filterLabel: "按产品区域筛选设计细节",
      scrollLeft: "查看前面的分类",
      scrollRight: "查看更多分类",
      cards: {
        effort: "推理强度",
        high: "高",
        shortQuestion: "用哪张封面？",
        shortFollowup: "标题放左上角",
      },
    },
    categories: {
      all: "全部",
      composer: "输入与操控",
      reading: "对话与阅读",
    },
    modelPicker: {
      title: "选模型、调推理强度、设速度，一列就够了",
      rationale:
        "在 T3 Code 里，我选完模型得往右看，调完推理强度又要折回左下角选速度。在 Bottega 里，我把这三项排成一列，顺着往下选就行。",
      motion:
        "我还给推理滑杆加了点动效。拖动滑块，颜色跟着推理强度变。选「快速」，滑杆里亮起几道流光。切到「极速」，连光都跑得更快了。",
      description:
        "白线标出视线路径。在 T3 Code 里，视线从左向右，再折回左下方。在 Bottega 里，视线从上往下，依次经过服务商、模型、推理强度和速度。",
    },
    promptStash: {
      title: "把暂存按钮收进输入框",
      intro:
        "我很喜欢暂存功能。提示词写到一半，突然想先问别的，按 ⌘S（Windows / Linux 用 Ctrl+S）就能把当前内容暂存起来并清空输入框；等忙完回来，点一下「暂存」，或在空输入框里再按一次 ⌘S，就能取回接着写。",
      rationale:
        "但我觉得 T3 Code 的设计不够好：暂存标签直接挂在输入框外头，提醒太强，写东西时一直顶在上面有点打扰。从数据归属来看，暂存的内容本来就属于输入框，所以我把暂存按钮放进了输入框里。同时为了减少打扰，开始输入内容后，这个暂存按钮也会消失。",
      caption:
        "点开「暂存」看看列表，或直接在两边输入框里打字试试。T3 Code 顶部的标签一直挂在外面；Bottega 的按钮收在框内，一有输入就消失。写完按 ⌘S（Windows / Linux 用 Ctrl+S）还能再暂存回去。",
      demo: {
        placeholder: "随便问点什么…",
        t3InputLabel: "T3 Code 输入框",
        bottegaInputLabel: "Bottega 输入框",
        stash: "暂存",
        openStash: "已暂存 {count} 条提示词，打开暂存列表",
        closeStash: "关闭暂存",
        stashedPrompts: "暂存的提示词",
        restorePrompt: "恢复暂存提示词：{prompt}",
        deletePrompt: "删除暂存的提示词",
        sendPrompt: "发送",
        reset: "重置示例",
        justNow: "刚刚",
        samples: [
          {
            text: "整理一下这周改动的更新日志，重点标出快捷键变化",
            time: "3 分钟前",
          },
          {
            text: "检查移动端在窄屏下会不会挤压底部按钮",
            time: "18 分钟前",
          },
        ],
      },
    },
    imageStack: {
      title: "一条消息，两张图",
      rationale:
        "在 T3 Code 里，我能并排看两张封面，但第一张右边的圆规看不全。在 Bottega 里，我把图叠起来，第一张能看全，下面就是我的问题。",
      caption: "点第一张试试。T3 Code 直接预览，Bottega 先展开。再点任一张预览，看完收起，接着读。",
      demo: {
        question: "这篇文章用哪张做封面？",
        tools: "绘图工具和圆规",
        paper: "纸、毛笔和墨水瓶",
        expand: "展开 2",
        collapse: "收起",
        expandImages: "展开 2 张图片",
        collapseImages: "收起图片",
        preview: "预览「{image}」",
        close: "关闭预览",
        previous: "上一张",
        next: "下一张",
      },
    },
    threadDirectory: {
      title: "聊了八天，怎么找回周三那句话？",
      rationale:
        "我记得周三聊过封面，却不记得是第几轮。在 Codex 的目录里，每轮对话占一条短线，聊久了就难找。Bottega 把过去的提问按天收起，今天的仍然逐条显示。",
      caption: "把鼠标移到短线上预览两边目录，点问题可直接回到对话。",
      touchCaption: "点短线预览两边目录，点问题可直接回到对话。",
      demo: {
        marks: "{count} 条短线",
        turns: "{count} 轮对话",
        today: "今天",
        back: "返回目录",
      },
      messages: {
        illustrate: ["给文章配两张插画", "一张画圆规和尺，另一张画纸和毛笔。"],
        background: ["背景都用米白色", "两张插画都用了暖白色的底。"],
        compass: ["把圆规往左挪一点", "圆规往中间移了，右边多出一些留白。"],
        simplify: ["第二张再简单一点", "只保留了纸、毛笔和墨水瓶。"],
        landscape: ["两张都导出横版", "两张图都用了 16∶9 的比例。"],
        compare: ["把两张插画并排放", "左边是绘图工具，右边是纸和笔。"],
        thumbnail: ["哪张缩小后更清楚？", "第二张。黑色的桌面和白纸对比更明显。"],
        coverAnswer: "我选第一张。圆规和尺子让人一眼就想到动手做东西。",
        title: ["试试把标题放在左上角", "左上角的留白够放一行标题。"],
        choice: ["就用第一张，别加字", "封面保留圆规和尺子，标题放在图外。"],
        mobile: ["再给我看一下移动版", "手机上能看到完整的封面，标题也没有折行。"],
        share: ["分享卡片也用这张图", "分享卡片和文章用了同一张封面。"],
        publish: ["把文章加入首页", "文章排在首页的第一位，封面用了周三选的那张图。"],
      },
    },
    controls: {
      play: "播放模型选择演示",
      pause: "暂停模型选择演示",
      resume: "继续播放模型选择演示",
      replay: "重播",
    },
    teaser: {
      topic: "桌面端 · 模型选择",
      title: "为什么把三列收成一列？",
      description: "对照两款产品的真实界面，看我怎样重新安排模型列表、推理强度和响应速度。",
      link: "查看设计细节",
    },
  },
  download: {
    short: "下载",
    viewRelease: "查看发布版本",
    releaseNotes: "发布说明与安装方法",
    action: {
      mac: "下载 macOS 版",
      windows: "下载 Windows 版",
      linux: "下载 Linux 版",
    },
    menuLabel: "选择平台",
    platforms: {
      mac: "Mac — Apple 芯片",
      windows: "Windows — x64",
      linux: "Linux — AppImage",
    },
  },
  downloadSection: {
    title: "用你已有的 Agent，立刻开始。",
    description: "Apple 芯片 Mac 免费下载。沿用已有订阅，文件留在本地，绝无遥测。",
    note: "核心代码 MIT · Apple 芯片 Mac · 零遥测",
    github: "在 GitHub 查看",
  },
  footer: {
    navigation: "页脚导航",
    tagline: "本地优先的多 AI Agent 工作台，集对话、可视化编辑与数据于一体。",
    contact: "客服与联系",
    groups: {
      product: "产品",
      compare: "产品对比",
      resources: "资源",
    },
    links: {
      pricing: "定价",
      compare: "全部对比",
      blog: "博客",
      designNotes: "设计细节",
      changelog: "更新日志",
      privacy: "隐私",
      terms: "服务条款",
      thanks: "特别感谢",
      github: "GitHub",
      issues: "问题",
      download: "下载",
    },
  },
  common: { readMore: "了解更多" },
  home: {
    hero: {
      title: ["不用懂代码，", "也能开发出好产品。"],
      codeWord: "代码",
      line2Split: ["也能开发出", "好产品。"],
      description: "使用你已订阅的 AI Agent。你专注真实界面与体验把关，AI 负责把代码写完。",
      designDetailsCta: "探索设计细节",
      codeWidgetLabel: "在代码标签与终端输出之间切换代码卡片",
      duoWidgetLabel: "在一站式工作台与随时随地手机联动预览之间切换",
      phoneTime: "9:36",
      chatChip: "随时随地",
      artifactChip: "一站式工作台",
    },
    workflow: {
      title: ["从写需求、做设计，到验收上线，", "都在一个地方完成。"],
      highlightPhrase: "一个地方",
      vesselWidgetLabel: "切换到下一个工作流阶段",
      lede: "不用在文档、画布、模拟器、Issue 和 PR 之间来回切换。需求、设计稿、验收截图、代码评审和业务数据都留在同一个地方，AI 随时能读到完整上下文。",
      featureCta: "了解 All-in-one",
      showcase: {
        ariaLabel: "产品开发 6 个步骤",
        steps: {
          docs: {
            title: "写需求开发文档",
            description:
              "在对话旁写需求和字段规则，划词留批注让 AI 直接改；文档留在项目里，后续步骤自动读取。",
            chatTitle: "v1.2 离线需求文档",
            ask: "结合上周反馈写一份「离线轨迹下载」需求开发文档，写清断网回退和字段约束。",
            trace1: "读取 Base 需求池（3 条反馈）",
            trace2: "写入 v1.2 离线需求开发文档",
            artifact: "v1.2 需求开发文档",
            reply: "已起草完成，断网策略与上限已写成表格。定好后就能直接照着画界面。",
          },
          canvas: {
            title: "画界面定交互",
            description: "AI 直接照着需求文档画出主要页面，点画面留修改意见，把交互定好再写代码。",
            chatTitle: "设计移动端界面",
            ask: "照着刚定稿的需求文档，在画布画出 Explore、Trail 和 Saved 三个界面。",
            trace1: "读取 prd-v1.2.md 断网规则",
            trace2: "在画布生成 3 屏核心界面",
            artifact: "Weekend Atlas · App screens",
            reply: "三屏已放进画布，Saved 页按文档预留了离线状态。点画面即可留评。",
          },
          device: {
            title: "真机预览",
            description:
              "手机模拟器就在聊天右侧实时运行，写完代码立刻上手试交互，看到不对直接让 AI 改。",
            chatTitle: "iPhone 18 Pro 真机预览",
            ask: "把刚画好的三屏跑进 iPhone 18 Pro 模拟器，我想直接测离线保存和底部抽屉。",
            trace1: "读取 prd-v1.2.md 与 3 屏定稿",
            trace2: "启动 iPhone 18 Pro · iOS 26",
            artifact: "iPhone 18 Pro · iOS 26",
            reply: "已在右侧真机模拟器跑起来了，顺手修掉了底部抽屉遮挡，你可以直接操作试试。",
          },
          review: {
            title: "上线前验界面",
            description:
              "发版前用 /review-ui 对照需求跑主流程、断网和空态，生成浅深双色真图验收地图。",
            chatTitle: "验收 Weekend Atlas",
            ask: "/review-ui 对照需求文档跑主路径、断网重试和收藏空态，生成验收地图。",
            trace1: "读取 prd-v1.2.md 验收清单",
            trace2: "截取 5 个状态浅深双色真图",
            artifact: "Weekend Atlas · UI Review",
            reply: "已实测 3 主屏与 2 异常态，保存浅深双色真图，未测项已单独标明。",
          },
          data: {
            title: "做汇报与存数据",
            description:
              "反馈和进度存在本地 Base，换别的 Agent 也能接着读；要汇报时顺手生成评审 PPT。",
          },
          pr: {
            title: "管 Issue 与审 PR",
            description:
              "从 Issue 直接拉起对话写代码，在聊天里查看 CI 检查与待处理评审，条件满足即可一键合并 PR。",
            chatTitle: "处理 #148 离线流量提醒",
            ask: "按 Issue #148 补上蜂窝网络超 30 MB 确认提示，改完顺手提 PR。",
            trace1: "读取 GitHub Issue #148 约束并关联对话",
            trace2: "推送 feat/offline-prompt 并打开 PR #242",
            reply: "已提交 PR #242，CI 检查全部通过，有 2 条评审意见待处理：",
          },
        },
        docsPanel: {
          docName: "Weekend Atlas v1.2 · 需求文档",
          tabLabel: "标签页 1",
          editing: "编辑中",
          youAvatar: "你",
          heading: "离线轨迹下载与断网回退方案",
          intro:
            "用户进山前点击「离线保存」，本地缓存轨迹、海拔图与路况照片。进入无信号区域后，详情页直接显示本地缓存并出现顶部重试条，绝不白屏。",
          fieldsHeading: "核心字段约束",
          colField: "字段",
          colType: "类型",
          colNote: "约束说明",
          row1Note: "默认上限 5 条路线",
          row2Note: "超 30 MB 提醒确认",
          checklistHeading: "发版前必查项",
          checks: [
            "弱网切飞行模式后，已缓存路线能正常展开海拔与照片。",
            "清空收藏夹后显示空态引导按钮，点击直达 Explore。",
            "单条离线包超 30 MB 时，在蜂窝网络下弹出确认提示。",
          ],
        },
        reviewPanel: {
          subtitle: "Weekend Atlas · 离线轨迹验收画布",
          offlineBypass: "无信号 · 离线回退缓存",
          exploreState: "首页 · 周边路线列表",
          trailState: "详情 · 海拔与离线保存",
          savedState: "已收藏 · 离线包",
          edgeOpen: "点选路线",
          decisionLine1: "网络",
          decisionLine2: "状态？",
          edgeOnline: "在线",
          edgeSave: "离线保存",
          branchesButton: "断网与空态",
        },
        dataPanel: {
          baseTitle: "Project Base · Weekend Atlas 需求与验收库",
          localDb: "本地数据库",
          views: ["表格", "看板", "图表", "画廊", "地图"],
          colItem: "需求 / 反馈",
          colStatus: "状态",
          colBundle: "离线包",
          colAgent: "记录方",
          rows: [
            { item: "离线轨迹本地缓存", status: "已验收", size: "14.2 MB" },
            { item: "超过 30 MB 流量提醒", status: "开发中", size: "32.8 MB" },
            { item: "收藏夹空态引导按钮", status: "已验收", size: "—" },
            { item: "弱网保留海拔与重试条", status: "已验收", size: "8.6 MB" },
            { item: "单设备 5 条缓存上限", status: "待确认", size: "64.0 MB" },
          ],
          summaryLeft: "共 12 条需求 · 已验收 9 条 · 多 Agent 共用",
          summaryRight: "总计 119.6 MB",
          chartTitle: "Base · 图表视图",
          chartVerified: "已验收",
          chartBuilding: "开发中",
          chartPending: "待确认",
          chartTrend: "近 7 天验收通过趋势",
          sheetTitle: "离线包容量测算.sheet",
          sheetColA: "A 路线",
          sheetColB: "B 切片",
          sheetColC: "C 大小",
          slidesTitle: "Weekend Atlas v1.2 · 评审汇报",
          addSlide: "+ 添加页",
          viewMenu: "视图",
          slide1Thumb: "v1.2 离线方案",
          slide2Title: "断网回退体验",
          slide2Sub: "缓存与重试条",
          slide3Title: "5 态真机验收",
          slide3Sub: "浅深双色实测",
          slideBody:
            "进山断网也能顺畅看路线：离线缓存、设计稿与 5 态真机验收截图已直接同步进汇报。",
          slideMetrics: ["3 主流程已验", "2 异常态通过", "0 阻塞"],
        },
        prPanel: {
          filesChanged: "4 个文件",
          checksPassed: "所有检查均已通过",
          unresolvedReviews: "2 条未解决评审",
          openDetails: "打开详情",
          cardAction: "处理评审",
          squashMerge: "Squash 合并",
          checkout: "检出",
          updatedAgo: "4 分钟前更新",
          tabSummary: "摘要",
          tabGuide: "导览",
          tabCode: "代码",
          reviewersLabel: "审查者",
          approved: "已批准",
          labelsLabel: "标签",
          descriptionLabel: "描述",
          description: "蜂窝网络下缓存超 30 MB 路线包前弹出确认框，关联 {issue}。",
          commentsHeading: "评论 (2)",
          hiddenCount: "已隐藏 1 条",
          commentAgo: "3 分钟前",
          fixAction: "修复",
          addToChat: "添加到聊天",
          commentBody: "蜂窝切回 Wi-Fi 后未重置弹窗确认态，建议在网络监听变化时自动收起提示。",
        },
      },
      stages: {
        design: {
          title: "定设计",
          note: "Design 画布",
          body: "先在画布对齐界面与流程，点选留批注，定稿再动工。",
        },
        preview: {
          title: "试效果",
          note: "真机模拟器 · 浏览器",
          body: "在对话旁的手机模拟器与内置浏览器直接运行，指哪改哪。",
        },
        verify: {
          title: "验界面",
          note: "/review-ui",
          body: "自动跑完主路径与异常分支，生成验收地图与诚实证据。",
        },
        docs: {
          title: "写文档",
          note: "Open Artifact",
          body: "文档、PPT 与表格开在对话旁，AI 起草，你随时接手编辑。",
        },
        base: {
          title: "管数据",
          note: "Base 本地库",
          body: "本地 Base 跨 Agent 共享数据，表格和看板都能直接用。",
        },
      },
      build: {
        eyebrow: "构建应用",
        title: "先设计，再运行，指哪改哪。",
        body: "在画布上设计界面，在对话旁的模拟器里直接运行，点选页面上的任意元素，告诉 Agent 怎么改。",
        cases: {
          canvas: {
            name: "画布",
            description: "可视化排布每个界面",
          },
          device: {
            name: "设备",
            description: "在 iOS 和 Android 上运行",
          },
          browser: {
            name: "浏览器",
            description: "点选元素，直接提修改",
          },
        },
      },
      reviewUi: {
        eyebrow: "界面验收",
        title: "跑一遍真实界面，把验收变成一张地图。",
        body: "输入 {command}，Agent 自动驱动真实浏览器与手机模拟器走完主路径和异常分支，成对截取浅深双色真图，输出离线可缩放的 UI Journey 验收地图与诚实证据清单。",
        themeSwitchLabel: "切换验收地图外观",
        themeLight: "浅色画布",
        themeDark: "深色画布",
        cases: {
          journey: {
            name: "主路径地图",
            description: "真实截图串起完整用户旅程",
          },
          branch: {
            name: "异常与分支",
            description: "弱网重试与空状态折叠展开",
          },
          evidence: {
            name: "诚实证据",
            description: "写明测过什么、没测什么",
          },
        },
      },
      docs: {
        eyebrow: "文档与数据",
        title: "不止写代码，还能做文档、PPT 和数据。",
        body: "让任意 Agent 写文档、做 PPT、建表格，在对话旁直接编辑。Base 统一保存共享数据，换哪个 Agent 都能接着用。编辑器来自 {project} 团队。",
        formats: {
          docs: {
            name: "文档",
            description: "方案与笔记",
          },
          slides: {
            name: "PPT",
            description: "演示文稿",
          },
          sheets: {
            name: "电子表格",
            description: "数据与进度表",
          },
          base: {
            name: "Base",
            description: "多 Agent 共享数据",
          },
        },
      },
    },
    agents: {
      title: ["用手机遥控电脑干活，", "继续用你已有的 Agent 和订阅。"],
      lede: "人在外面也能用手机给电脑上的 Agent 派活、看进度、批准修改。直接接入你已有的 AI 订阅，不用另买套餐，项目文件也始终留在你的电脑里。",
      featureCta: "了解远程控制",
      showcase: {
        ariaLabel: "远程控制与多 Agent 能力",
        plansReelDescription:
          "Bottega 桌面工作区演示：在对话中途打开 Composer 模型选择器，从 Codex GPT-6.2-Sol 切换到 Claude Opus 5，放大展示对话中的模型切换记录与接力回复，再拉远回到完整窗口。",
        replayPlans: "重播模型切换演示",
        steps: {
          remote: {
            title: "手机遥控电脑",
            description:
              "人在外面也能用手机发任务、看实时文件改动、批准本机命令；Bottega Connect 只负责转发传输，不对对话和项目文件做中心化存储。",
          },
          sync: {
            title: "手机看画布、控真机",
            description:
              "电脑上的 Canvas 画布同步到手机，随时切屏查看、点画面留批注；电脑跑着的 iOS 与 Android 真机模拟器，也能在手机上直接触控调试，操作实时回传本机。",
            canvasHint: "Canvas 画布 · 单屏聚焦与批注同步",
            deviceHint: "真机模拟器 · 实时画面与直接触控",
          },
          plans: {
            title: "沿用已有 Agent 订阅",
            description:
              "直接登录你电脑里装好的 Codex、Claude Code、Kimi Code、OpenCode 等官方 CLI，或通过 ACP 接入更多 Agent，不用重复付费。",
            blogLink: "为什么我同时订阅了多个 AI 套餐",
          },
          handoff: {
            title: "多 Agent 接力协作",
            description:
              "Claude 在 Canvas 定稿后交给 Codex 写代码、Kimi 跑移动端检查，所有过程与结果都汇总回同一个对话。",
          },
        },
        bridgePanel: {
          threadTitle: "离线轨迹",
          prompt: "补上离线缓存降级提示，改完在 Mac 上跑单测。",
          phoneIntro: "已准备好修改离线横幅并运行本机离线测试套件。",
          approvalEyebrow: "需要批准",
          approvalHeading: "运行命令",
          commandLabel: "命令",
          allowOnce: "仅允许本次",
          allowed: "✓ 已允许",
          allowSession: "本次会话始终允许",
          decline: "拒绝",
          desktopApprovalTitle: "命令执行审批",
          approve: "批准",
          phoneRunning: "正在运行 pnpm test:offline…",
          desktopRunning: "正在 MacBook Pro 本机运行…",
          workedFor: "已运行 1 分 18 秒",
          edited: "已修改",
          ran: "已运行",
          testsPassed: "14 项通过",
          phoneReply: "已补上离线降级横幅与缓存海拔，14 项离线测试均在你的 Mac 上通过。",
          desktopReply:
            "已补上带缓存海拔和重试条的离线降级横幅，14 项离线测试均已在你的 Mac 本机通过。",
        },
        syncPanel: {
          canvasTab: "Canvas 画布看评",
          deviceTab: "真机模拟器触控",
          mobileBoard2: "Trail · 画板 2 / 3",
          mobileBoard3: "Saved · 画板 3 / 3",
          commentTitle: "批注 #1",
          commentSynced: "已同步到电脑",
          commentText: "顶部补一行离线重试提示",
          pcCommentSource: "手机画布批注 · Saved",
        },
        bento: {
          remoteTitle: "用手机遥控你的电脑",
          remoteDescription:
            "离开工位也能审批运行、批注 Canvas 画布、触控调试真机模拟器。Bottega Connect 仅转发传输，不集中存储你的对话或文件。",
          scenesAriaLabel: "远程控制场景",
          scenes: {
            approval: {
              title: "批准本机命令",
              description: "手机放行运行，实时看 Mac 文件改动",
            },
            canvas: {
              title: "Canvas 画布看评",
              description: "手机查看电脑画板并同步留批注",
            },
            device: {
              title: "真机模拟器触控",
              description: "直接触控电脑上的 iOS 与 Android 模拟器",
            },
          },
          plansSubtitle: "直接沿用你已经付费的 AI 订阅，接进来就能用，不用重复花钱。",
          plansGridLabel: "支持 16 种主流 AI 方案",
        },
      },
    },
    trust: {
      title: ["代码开源，", "数据留在本机，", "不收集任何使用信息。"],
      lede: "Bottega 自研代码以 MIT 协议开源，不含统计、埋点或崩溃上报。每个 Agent 都直接使用你自己的官方账号登录。",
      github: "在 GitHub 查看",
      points: [
        {
          title: "MIT 开源核心。",
          body: "每一行代码和依赖都可自由审阅，也可以随时 Fork 并自行编译桌面端安装包。",
        },
        {
          title: "保存在你的本地文件夹。",
          body: "对话、项目、Base、App 与 Skills 均以可读文件留在本机，备份只需复制文件夹。",
        },
        {
          title: "零遥测与追踪。",
          body: "不含分析、追踪或崩溃上报；除非你主动导出，运行日志只会留在本地。",
        },
      ],
      showcase: {
        ariaLabel: "开源源码与零遥测校验",
        cardTitle: "审阅源码并自行构建",
        copyCommands: "复制命令",
        copied: "已复制",
        steps: {
          source: {
            title: "MIT 开源，绝无遥测",
            description:
              "Bottega 自研代码采用 MIT 许可，不含任何追踪或统计代码：使用数据不会上传到我们的服务器，日志也仅留在本机（除非你自行配置导出）。随时可以审阅源码、核对依赖或自行编译。",
            note: "内置的 Canvas、Slides 和 Design System 等编辑器保留各自许可，商业分发或托管前请先查阅。",
          },
          relay: {
            title: "Connect 仅做转发传输",
            description:
              "开启 Bottega Connect 用手机远程控制电脑时，手机与电脑间的通信经由隧道实时转发，不对对话记录和项目文件做中心化存储；关闭连接仍可纯本地运行。",
          },
        },
        terminal: {
          cloned: "已把 Bottega 克隆到 ./Bottega",
          installed: "依赖已安装",
          noTracking: "没有分析或跟踪相关的依赖",
        },
        relayPanel: {
          phoneTitle: "你的手机",
          phoneSub: "发指令 · 批命令",
          relayTitle: "Connect 隧道",
          relayStatus: "仅实时转发",
          relaySub: "不存对话 · 不存文件",
          computerTitle: "你的电脑",
          computerSub: "运行与本地落盘",
          caption: "对话和项目文件留在你的电脑，不做中心化存储",
        },
      },
    },
    apps: {
      eyebrow: "App · Dock · 小组件",
      title: ["构建 AI 原生 App。", "让它们始终一键可达。"],
      lede: "描述一个 App，Bottega 就把它造出来——数据、界面、权限都在内。把它固定到 Bottega Dock，与 Mac 上的其他应用并排；工作时，让小组件替你盯着各家 AI 套餐。",
      cells: [
        {
          title: "App",
          tag: "描述 → 构建 → 修改",
          body: "说出你要什么，得到一个自带数据和界面、可以直接用的 App。要改，也还是同一种方式：对话。",
        },
        {
          title: "Bottega Dock",
          tag: "替代，或与系统程序坞并存",
          body: "屏幕底部的一条栏，放你的 App、访达、下载和废纸篓。系统程序坞始终一键就能换回来。",
        },
        {
          title: "小组件",
          tag: "实时 · 共享屏幕时可隐藏",
          body: "AI 额度和今日用量，直接显示在 Dock 上。套餐快用完时，圆环会变成橙色。",
        },
      ],
      build: {
        eyebrow: "App",
        title: "说出来，Bottega 就造出来。",
        body: "构建 AI 健身教练、AI 记账工具，或任何只属于你的东西。Bottega 会把想法从数据到界面变成可运行的 App。随产品附带四个 App：",
      },
      dock: {
        eyebrow: "Dock",
        title: "你的 App，有自己的 Dock。",
        body: "Bottega Dock 适用于搭载 Apple 芯片并运行 macOS 26.x 或 27.x 的 Mac，让你从专属栏打开 Bottega App。共存模式保留系统程序坞。替代模式需要安装校验通过，并由你最终确认。物理 macOS 26、签名包替代、注销或重启后的恢复以及显示器切换仍需单独验收。",
        points: [
          "一次点击打开任意 Bottega App",
          "共存模式保留 macOS 程序坞",
          "访达、下载和 Mac 应用也能放在旁边",
        ],
      },
      widgets: {
        eyebrow: "小组件",
        title: "小组件，自己做。",
        body: "Dock 上也能放小组件，做法和 App 一样：描述一个，Agent 就把它做出来。从 AI 额度开始——各个 Agent 套餐还剩多少——或者让它帮你盯预算、盯这周的训练。",
        cases: [
          "Codex、Claude 和 Kimi 并排显示",
          "今日 Token 数与估算费用",
          "支出追踪器里本月的总支出",
          "健身日志里的连续训练天数",
        ],
      },
    },
    faq: {
      title: "常见问题",
      lede: "还有其他问题？Bottega 开发者会阅读每一条 issue。",
      issues: "去 GitHub 提问",
      items: [
        {
          question: "Bottega 免费吗？",
          answer:
            "免费。在自己的电脑上使用 Bottega 是免费的，直接用你已有的 Agent 订阅即可。Bottega 自研代码采用 MIT 许可，内置组件保留各自许可。通过 Bottega Connect 从其他设备远程控制电脑，可以免费试用 7 天，之后需要购买方案。",
          pricingLinkLabel: "查看方案和价格",
        },
        {
          question: "支持哪些 Agent？",
          answer:
            "在「设置 › 智能体提供方」中可直接添加 Codex、Claude Code、OpenCode、Cursor、Grok、Antigravity、Kiro、Pi、Muse Code 和 fx。也可以在 ACP Registry 中添加 Kimi Code、Devin 等，或接入 Hermes Agent、DeepSeek Harness 等本地 ACP Agent。",
        },
        {
          question: "需要 API Key 或新的订阅吗？",
          answer:
            "不需要。直接用你已有的 Agent 账号或订阅就行——按各家 Agent 的方式登录或填入 API Key 即可。",
        },
        {
          question: "我的数据存在哪里？",
          answer:
            "保存在你指定的本地文件夹里。对话、附件、项目、Base、App 和 Skills 都是普通可读文件，直接复制整个文件夹就能备份。",
        },
        {
          question: "远程控制时，对话会被别人看到吗？",
          answer:
            "Bottega Connect 会保护传输中的对话。隧道服务商可以在转发时读取对话内容。端到端加密推出后，对话会先在你的设备上加密再发送，转发服务只能看到密文。",
        },
        {
          question: "支持哪些平台？",
          answer:
            "桌面端提供 Apple 芯片 Mac、Windows（x64）和 Linux（x64）安装包。打开远程控制后，也可以在 iOS 和 Android 手机上使用。版本与升级说明请查看更新日志。",
        },
        {
          question: "可以发布我自己的版本吗？",
          answer:
            "可以。Fork 仓库后按需修改，三条命令即可构建。Bottega 自研代码采用 MIT 许可，内置组件保留各自许可。其中 Canvas、Slides 和 Design System 编辑器采用 BaoCut Community License，如需商业分发、集成到商业软件或提供商业托管服务，需向相关权利方另行取得书面授权。",
        },
      ],
    },
  },
  blog: {
    metaTitle: "和 Agent 一起做 Bottega",
    metaDescription: "从第一张草图到最后一轮代码审查，我是怎么和 Agent 一起做产品的。",
    eyebrow: "博客",
    title: "用 Bottega 做 Bottega",
    introduction: "从第一张草图到最后一轮代码审查，我是怎么和 Agent 一起做产品的。",
    readPost: "阅读全文",
    leadSectionLabel: "精选导读",
    morePostsLabel: "更多文章",
    outlineLabel: "文章脉络",
    pinnedLabel: "置顶",
    topicNavLabel: "博客分类",
    allTopics: "全部",
    updatedLabel: "更新于 {date}",
    topics: {
      workflow: {
        label: "工作流",
        metaTitle: "Bottega 工作流 — 多 Agent 开发、验收与审查",
        metaDescription:
          "在 Bottega 中用多 Agent 开发产品的真实工作流，涵盖需求文档、界面验收、多订阅搭配与跨模型代码审查。",
        pageTitle: "Bottega 工作流 — 第 {page} 页",
        pageDescription:
          "Bottega 工作流第 {page} 页（共 {total} 页）——多 Agent 协作、多订阅搭配与代码审查实践。",
      },
      philosophy: {
        label: "产品与理念",
        metaTitle: "Bottega 产品与理念 — 本地优先、All-in-one 与开源",
        metaDescription:
          "为什么基于 T3 Code 打造零遥测的本地优先工作台，为什么坚持 All-in-one，以及我们对定价与开源的思考。",
        pageTitle: "Bottega 产品与理念 — 第 {page} 页",
        pageDescription:
          "Bottega 产品与理念第 {page} 页（共 {total} 页）——本地优先理念、产品取舍与商业模式思考。",
      },
    },
    authorCard: {
      eyebrow: "作者",
      role: "Bottega 发起人与维护者",
      bio: "打造本地优先的多 Agent 工作台，核心代码开源，产品端零遥测。",
      githubLabel: "GitHub",
      xLabel: "@thinkingjimmy",
    },
    related: {
      heading: "延伸阅读",
      allPosts: "全部文章",
    },
    pagination: {
      label: "文章分页导航",
      previous: "上一页",
      next: "下一页",
      pageIndicator: "第 {page} 页 / 共 {total} 页",
      pageLabel: "第 {page} 页",
      pageTitle: "和 Agent 一起做 Bottega — 第 {page} 页",
      pageDescription:
        "第 {page} 页（共 {total} 页）——从第一张草图到最后一轮代码审查，我是怎么和 Agent 一起做产品的。",
    },
  },
  changelog: {
    metaTitle: "Bottega 更新日志 — 版本发布与产品里程碑",
    metaDescription: "Bottega 产品里程碑，以及各项能力首次形成完整形态的时间。",
    eyebrow: "更新日志",
    title: "真正交付了什么。",
    introduction:
      "这里只记录产品里程碑，不堆叠内部迭代。每个日期表示对应能力首次形成真正可用的完整形态。",
  },
  privacy: {
    metaTitle: "隐私",
    metaDescription: "Bottega 不收集使用数据。哪些内容留在你的电脑上，哪些会离开，以及原因。",
    eyebrow: "隐私",
    title: "你的工作属于你自己。",
    introduction:
      "Bottega 不收集你的使用数据。发送这类数据的代码不在产品里，所以没有需要关闭的开关。",
    updated: "最后更新：2026-12-26",
    sections: [
      {
        title: "我们不收集什么",
        paragraphs: ["Bottega 的桌面端、网页端和手机端都没有产品分析、崩溃上报和使用追踪。"],
        items: [
          "不记录你做了什么、用了哪些功能、选了哪个模型。",
          "不上报崩溃和错误。",
          "没有用于统计的标识：你在应用里做的事不会和你本人、你的账号、设备或电脑关联起来。Bottega Connect 需要账号编号和电脑编号才能工作，具体见下文的 Bottega Connect 一节。",
        ],
      },
      {
        title: "你的工作存在哪里",
        paragraphs: [
          "你的对话、代码、数据、文档和 App 都是你自己电脑上的文件，位于项目文件夹和 Bottega 的主目录里。不用 Bottega 也能打开它们。",
        ],
        items: ["日志和使用记录是本地文件。Bottega 不会把它们发送到任何地方。"],
      },
      {
        title: "哪些内容会离开你的电脑",
        paragraphs: ["有些功能需要联网。下面的每个请求只用于对应的功能。"],
        items: [
          "你选的 AI：你的消息和代码会发给你安装并选择的 agent 的提供方，适用该提供方自己的条款。",
          "Agent 安装器与登录：当你点击安装 Claude Code、Codex 或 Antigravity CLI 时，Bottega 会在所选电脑上运行对应厂商的官方安装脚本（claude.ai、chatgpt.com 或 antigravity.google）。你输入的登录码或 API 密钥只会通过当前连接发送给该电脑上的 CLI（使用 Bottega Connect 时会经由 Bottega 中继转发），Bottega 从不存储或记录。",
          "更新：应用向 GitHub 查询最新版本，带上自己的版本号和平台。",
          "模型列表和价格：来自各提供方和 GitHub 的公开文件。",
          "链接图标：对话里出现公开网站的链接时，应用向 Google 的图标服务请求图标，带上该网站的域名。本机和内网地址不会发送。",
          "官方模板市场：当你首次打开「创作空间 → 模板」（本地无缓存）、查看缓存列表中尚未缓存的模板图标或预览图、点击刷新、预览/安装/更新官方模板，或对话中的 agent 发起官方模板安装请求时（Bottega 会在展示确认卡前先从 GitHub 拉取模板包做静态安全扫描，即使随后拒绝也会产生此次只读拉取），Bottega 仅从 GitHub（openartifactsai/open-artifacts-templates）读取公开模板文件。安装计数已关闭，不会请求 open-artifacts.ai；使用模板创作时，你的材料与附件仅发送给你选定的 AI 服务商。",
          "Agent 反馈：你让 agent 报告 Bottega 的问题时，它会先在一张卡片里把报告给你看。你从卡片把它作为新的 GitHub issue 打开，并用自己的 GitHub 账号提交。报告不包含对话内容，其他人可以看到这个 issue。你可以在设置里关闭这个功能。",
          "地图：Base 的地图视图向 OpenFreeMap 请求屏幕上的区域。",
          "追踪导出：只发送到你自己在设置里填写的地址。",
          "受管策略：当管理员部署了带签名的远程策略文件时，应用会在启动时通过 HTTPS 获取该策略文档，不发送任何用户数据。",
        ],
      },
      {
        title: "官网统计",
        paragraphs: [
          "零遥测承诺覆盖 Bottega 产品本身。公开官网（www.getbottega.app）使用 Google Analytics 来统计页面访问与流量情况。",
        ],
        items: [
          "Google Analytics 仅运行在公开营销页面，绝不会运行在 Bottega 桌面端、网页端或移动端应用内。",
          "桌面端登录回跳页（www.getbottega.app/auth/desktop/）不加载 Google Analytics，登录回调参数不会发送给第三方脚本。",
          "付款后返回的页面（www.getbottega.app/purchase/done/）不加载 Google Analytics，也不发送来源地址（referrer），因此地址里的购买编号不会到达第三方脚本。",
        ],
      },
      {
        title: "Bottega Connect",
        paragraphs: [
          "Bottega Connect 是可选功能，让手机可以连接你的电脑。登录后，登录服务和 Bottega 中继会保存你的账号、电脑和设备的名称，以及通知用的令牌。在桌面端登录时，应用还会确认静态回跳页 www.getbottega.app/auth/desktop/ 可访问（不发送任何账号信息），让浏览器停在登录确认页并在本地把登录结果交回桌面端。",
          "设备会尽可能直连，也可以通过隧道连接你的电脑。中继的运行日志记录错误率和请求耗时，不包含你的身份信息。",
          "当你让设备退出账号时，中继会记录账号标识、设备密钥指纹、本次登录标识、撤销版本和每台相关电脑的回执。电脑确认执行后，中继会移除这台电脑的待办记录。为防止旧登录重新生效，中继会把账号标识、设备密钥指纹、本次登录标识和撤销版本保留到你删除账号时。每台电脑每 15 分钟补查一次，收到撤销后立即执行。",
          "为避免重复提醒，中继会同步你已读的登录提醒和已确认的设备。同步记录包括账号、设备密钥、本次登录、电脑和事件的标识，以及事件发生时间，不含提醒正文、设备名称或 IP 地址。已读和确认记录在事件发生 30 天后过期，删除账号时一并清除。设备确认仅对本次登录有效。每台电脑仍分别决定是否允许访问。",
          "免费试用结束后，远程控制需要 Bottega Connect 方案。方案由 Bottega 自己的计费服务管理，付款由 Waffo Pancake 处理。计费服务不记录你的使用情况，它只回答你的账号有几台电脑可以打开远程控制。",
        ],
        items: [
          "方案状态：Bottega 中继会向 Bottega 的计费服务询问你的方案状态。每次询问都带着你的账号编号；询问涉及某一台电脑时，还带着这台电脑在账号里的编号。任何一次询问都不包含你的工作内容。",
          "中继询问的时机：你登录、打开连接页或回到应用窗口时；电脑启动、登录、接替另一台电脑或再次申请隧道时；到了中继告诉电脑的下次检查时间时；账号里第一台电脑打开远程控制时（这次询问还带着打开的时间）；你的设备列出你的电脑或连接其中一台时；电脑把 Agent 的动态发到你的手机时；以及大约每五分钟一次，针对每个有电脑登录的账号。每五分钟的询问只带账号编号。",
          "电脑检查自己的方案：电脑会在上面列出的时机向中继询问方案，另外还有这些时候：中继通知它检查时、它与中继网络的连接断开时、你在这台电脑上运行 bottega connect status 时。每次请求只带同样的两个编号，没有别的内容。请求没有得到回答时，电脑会在一分钟后再问一次。",
          "购买：点击「购买」并在浏览器里付款时，计费服务和 Waffo Pancake 会收到你的账号编号、邮箱、所选的方案、你使用的语言、发起购买的电脑和你选择保留的电脑的编号，以及应用上次看到的方案版本。邮箱用于预填付款页，计费服务不保存它。",
          "价格、付款确认和订单：连接页的登录界面打开时，应用会询问价格，这个请求不带任何账号信息。你从付款页回来时，中继会向计费服务询问这笔购买的结果，带着你的账号编号和这笔购买的编号。你打开订单时，链接里带着你的账号编号和语言，不带邮箱。",
          "付款信息：你的付款信息和账单地址只提供给 Waffo Pancake，由它按自己的隐私政策处理。",
          "付款通知：Waffo Pancake 通知计费服务付款结果时，通知里带有一部分买家信息：邮箱、付款方式、卡组织和卡号后四位，以及账单地址所在的国家。计费服务不保存这些信息。",
          "中继保存的方案信息：计费服务对你的账号的最近一次回答（中继最多使用一分钟），以及你的账号第一次打开远程控制的时间。你在某台电脑上发起购买后，中继会保存你的账号编号、这台电脑的编号和发起时间 30 分钟；每五分钟运行一次的清理会删除更早的记录。某台电脑需要再次检查方案时，中继会保存你的账号编号、这台电脑的编号、需要检查的起始时间和中继上次通知它的时间，直到这台电脑检查完为止。每五分钟的检查没能在时限内做完时，中继会保存它停在的那个账号的编号，直到下一次运行。",
          "计费服务保存的内容：账号编号、试用的起止时间、订单编号、付款时间、币种和金额、退款金额、购买时的报价、每段有效期的方案和起止时间，以及你选择保留的电脑的编号。",
          "删除账号：删除账号时，计费服务会删除你的账号记录、报价和电脑编号。订单、有效期、退款和付款事件是收款记录，会保留下来，其中的账号编号换成无法还原的标记。中继会删除它保存的账号记录，然后带着你的账号编号通知计费服务。在通知之前，中继只保留你的账号编号。",
          "有疑问或发现错误：请发送邮件至 privacy@getbottega.app，或在 GitHub 的 Bottega 仓库提交 issue。",
          "本页内容有变更时，会在这里更新并标明新的日期。",
        ],
      },
    ],
  },
  terms: {
    metaTitle: "服务条款",
    metaDescription:
      "Bottega 与 Bottega Connect 的产品使用规则、软件许可、付费与不支持退款政策、用户违约责任及免责声明。",
    eyebrow: "服务条款",
    title: "使用 Bottega 的清晰规则。",
    introduction:
      "本条款适用于你对 Bottega 网站、桌面端、网页端、移动端应用以及 Bottega Connect 等托管服务的使用。下载、访问或使用 Bottega，即表示你同意遵守本条款。",
    updated: "最后更新：2026-12-22",
    privacyNote: "了解 Bottega 如何处理你的数据，以及哪些内容会离开你的电脑。",
    privacyLink: "隐私政策",
    pricingLink: "方案和价格",
    sections: [
      {
        title: "适用范围与条款接受",
        paragraphs: [
          "Bottega 提供本地优先的工作台软件，以及可选的托管服务（包括用于跨设备远程连接的 Bottega Connect）。",
        ],
        items: [
          "下载、访问、使用 Bottega 或注册 Bottega Connect 账号，即表示你已阅读、理解并同意本条款，且具备订立本条款的民事行为能力。",
          "如果你代表公司、团队或其他组织使用 Bottega，即表示你有权代表该组织接受本条款的约束。",
          "特定付费方案或可选功能可能在结账页面或应用内展示补充说明，该等说明与本页条款共同适用。",
        ],
      },
      {
        title: "产品使用规则与账号安全",
        paragraphs: [
          "你需自行负责 Bottega 的本地配置、账号与凭证保管，以及对所接入 AI Agent 和托管中继服务的合规使用。",
        ],
        items: [
          "账号与设备安全：请妥善保管你的 Bottega Connect 登录凭证、已绑定电脑、设备、配对令牌以及第三方 API Key；如发现泄露或异常，应及时撤销相关授权。",
          "合规使用：不得利用 Bottega 或 Bottega Connect 从事违法违规活动、传播恶意程序、未经授权访问第三方系统，或实施损害他人合法权益的行为。",
          "维护托管服务稳定：不得攻击、恶意施压、未经授权转售 Bottega Connect 及其中继基础设施，也不得绕过设备名额、隧道或连接数量等技术限制。",
          "第三方 AI 提供方：Bottega 用于连接你自行选择并安装的 AI Agent 与外部服务（例如 Codex、Claude Code、OpenCode、Cursor、Kimi Code 等）。你对这些服务的使用受各提供方自身条款、计费与配额规则约束。",
        ],
      },
      {
        title: "软件许可与内容归属",
        paragraphs: [
          "你的工作文件保存在本地设备上（发送给 AI Agent 的提示词与代码由你所选的提供方处理），软件内置的开源与第三方组件继续适用各自的许可证。",
        ],
        items: [
          "内容归属用户：你在 Bottega 中产生或处理的对话、代码、文件、Base 数据、文档和 App 的全部权利均归你所有，Bottega 不主张任何所有权。",
          "组件许可边界：Bottega 自研核心代码采用 MIT 许可，内置组件保留各自许可。其中 Canvas、Slides 和 Design System 编辑器采用 BaoCut Community License，如需商业分发、集成到商业软件或提供商业托管服务，须另行取得权利方的书面授权。",
          "品牌与网站资产：不得使用 Bottega 名称、标志或网站设计来暗示官方背书，或使他人对修改后分发版本的来源产生误解。",
        ],
      },
      {
        title: "付费方案与付款",
        paragraphs: [
          "在自己的电脑上使用 Bottega 是免费的。通过 Bottega Connect 从其他设备远程控制你的电脑，在免费试用结束后需要购买方案。",
        ],
        items: [
          "免费试用：每个账号有一次 7 天的免费试用，从账号里第一台电脑打开远程控制时开始。试用期内最多 3 台电脑可以打开远程控制，不需要绑定银行卡。",
          "方案：Basic 允许 1 台电脑打开远程控制，Pro 允许 3 台电脑同时打开远程控制。手机、平板和只用来控制其他电脑的电脑不计入台数。当前价格见定价页。",
          "一次性购买：方案是一次性购买，有效期一年，从付款那一刻起算。方案不会自动续费；除非你再次购买，否则不会再向你收款。在到期前再次购买时，新的一年接在当前有效期之后。",
          "方案到期：试用结束或一年到期时，所有电脑的远程控制暂停，直到你再次购买。电脑保持登录，在每台电脑上本地使用 Bottega 不受影响。",
          "付款与卖方：付款由 Waffo Pancake 处理，它是这笔交易的卖方（seller of record）。方案、适用的税费和应付总额会在你确认付款前显示。收据由 Waffo Pancake 发送，你的付款信息由它按自己的条款处理。",
          "方案与价格的调整：我们可能调整方案的内容，或调整以后购买的价格。调整不影响你已经付款的那一年。",
        ],
      },
      {
        title: "退款",
        paragraphs: ["购买后不退款，法律另有强制规定的除外。请先用免费试用来决定是否购买。"],
        items: [
          "不退款：付款完成后，我们不提供全额或部分退款，不折算未使用的时间，也不支持换购。",
          "法律要求的退款：本条款不限制法律规定不可放弃的权利。这类退款由作为卖方的 Waffo Pancake 处理。",
          "退款和拒付会终止权益：一笔订单被全额退款，或被发起拒付时，这笔订单带来的使用权限随即终止。只退了一部分时，权限不变。",
          "购买前请确认：请在付款页核对所选方案和应付总额。订单问题请写信到 support@getbottega.app。",
        ],
      },
      {
        title: "用户违约责任与服务中止",
        paragraphs: [
          "违反本条款或滥用托管服务将触发服务限制或终止措施，并需由违约方承担相应责任。",
        ],
        items: [
          "违约处置与中止服务：如果你违反本条款、滥用 Bottega Connect 及其中继资源、试图绕过技术或计费限制，或逾期未支付应付费用，我们有权在不事先通知且不予退款的情况下，限制、暂停或终止你的账号及托管服务访问权限。",
          "违约赔偿责任：因你违反本条款、违法使用本产品、侵犯第三方合法权益，或通过你的账号、设备及所连接 Agent 执行操作而引发的任何损失、索赔、责任或合理费用（包括第三方索赔与处置成本），均由你自行承担并负责赔偿。",
          "不影响本地数据：暂停或终止托管账号仅停止对 Bottega Connect 及相关托管服务的访问，不会删除保存在你本地电脑上的任何文件。",
        ],
      },
      {
        title: "免责声明与责任限制",
        paragraphs: [
          "Bottega 软件及相关托管服务（包括测试版功能与 Bottega Connect）均按「现状」与「可用状态」提供，不附带任何明示或默示保证。",
        ],
        items: [
          "本地执行风险：Bottega 会以你当前操作系统用户的权限在本地运行编程 Agent、终端与工具，本身并非安全沙箱。你须自行审查 Agent 执行的命令与修改，做好数据备份，并对设备、文件、代码仓库或外部系统产生的全部影响承担责任。",
          "AI 输出与服务可用性：AI 模型可能生成不准确、不完整或存在风险的内容与指令，第三方提供方或隧道基础设施亦可能发生中断。Bottega 不对输出准确性或服务持续不间断运行作任何保证。",
          "自定义前端与扩展风险：加载自定义前端、第三方 MCP 服务或外部 Skills 均由你自行评估并承担风险。",
          "责任上限：在适用法律允许的最大范围内，Bottega 及其维护者、贡献者不对任何间接、附带、特殊、衍生或惩罚性损害，以及数据丢失、利润损失或业务中断承担责任。对于因 Bottega 引发或与之相关的任何索赔，我们的累计赔偿总额不超过你在索赔发生前 12 个月内实际向 Bottega 支付的付费服务金额（如仅使用免费功能，则为零）。",
        ],
      },
      {
        title: "条款变更与联系方式",
        paragraphs: [
          "随着产品演进，我们可能更新 Bottega 功能、调整或停止部分测试版及托管服务，并不时修订本条款。",
        ],
        items: [
          "条款更新：修订后的条款将在本页发布并更新日期后生效。若你在条款更新生效后继续使用 Bottega，即视为接受修订后的条款。",
          "条款可分割性：如本条款中任何条文被依法认定为无效或不可执行，其余条文仍继续完全有效。",
          "联系我们：涉及账号、账单或本条款的问题，请发送邮件至 support@getbottega.app；一般性产品疑问也可在 GitHub 的 Bottega 仓库提交 issue。",
        ],
      },
    ],
  },
  purchaseDone: {
    metaTitle: "Bottega Connect 购买",
    metaDescription: "购买 Bottega Connect 方案后，从这里回到 Bottega。",
    states: {
      paid: {
        title: "已收到付款",
        body: "回到 Bottega 就可以了。远程控制会在几分钟内自动恢复。如果你保留的是另一台电脑，在那台电脑上打开 Bottega，会马上恢复。",
      },
      recorded: {
        title: "这笔购买已经记下",
        body: "回到 Bottega 查看你的方案。",
      },
      "link-expired": {
        title: "这个付款链接已过期",
        body: "请在 Bottega 里重新打开方案，获取新的链接。",
      },
      "not-allowed": {
        title: "你的账号现在不能进行这笔购买",
      },
      unavailable: {
        title: "付款页没能打开",
        body: "请稍后再试。",
      },
      unknown: {
        title: "回到 Bottega 查看你的方案",
      },
    },
    backToBottega: "回到 Bottega",
    ifNotOpened: "如果 Bottega 没有打开，请自己切换过去。方案会在那里更新。",
  },
  thanks: {
    metaTitle: "特别感谢",
    metaDescription: "成就 Bottega 的开源项目——特别感谢 T3 Code 与 Open Artifact。",
    eyebrow: "特别感谢",
    title: "心怀感激，携手共建。",
    introduction: "Bottega 站在公开分享作品的开源建设者肩上。以下两个项目让 Bottega 成为可能。",
    visitRepo: "访问 GitHub",
    projects: [
      {
        id: "t3code",
        name: "T3 Code",
        repo: "pingdotgg/t3code",
        url: "https://github.com/pingdotgg/t3code",
        role: "上游基础架构 · MIT 许可",
        summary:
          "Bottega 基于 T3 Code 分支演进而来。它的桌面端、网页端与移动端架构、事件溯源编排引擎以及多 Agent 运行时，构成了 Bottega 的根基。",
        note: "感谢 Theo、Julius 以及所有 T3 Code 贡献者，以开源方式打造了如此轻快出色的编程 Agent 工作台。",
      },
      {
        id: "open-artifact",
        name: "Open Artifact",
        repo: "JimLiu/open-artifact",
        url: "https://github.com/JimLiu/open-artifact",
        role: "可视化编辑器 · 画布、文档、PPT 与表格",
        summary:
          "Open Artifact 为 Bottega 提供了丰富的内置编辑器，让你能在对话旁直接预览和编辑 Canvas 画布、文档、PPT、电子表格与设计系统。",
        note: "感谢 JimLiu 和 Open Artifact 团队打造了这些编辑器，让 Agent 的产出不再局限于纯文本。",
      },
    ],
    closingTitle: "同样感谢开源社区的每一位伙伴",
    closingBody:
      "感谢各家 Agent CLI 团队、所有开源依赖的维护者，以及提出反馈和建议、推动 Bottega 不断前进的用户。",
    licensesLink: "在 GitHub 查看完整组件许可说明",
  },
  features: {
    sidebarLabel: "功能",
    onThisPage: "本页内容",
    sidebarNavigation: "功能文档",
    breadcrumb: "功能",
    "why-all-in-one": {
      metaTitle: "All-in-one — 写需求、做设计到上线验收的一站式 AI 工作台",
      metaDescription:
        "接进你已订阅的各家 Agent，同一条对话随时换模型接力，把写需求、画界面、真机调试、上线验收、本地数据与手机遥控收在同一个工作台里。",
      label: "All-in-one",
      menuCopy: "换个 Agent，在同一条对话里接着做。",
      deck: "接进你已订阅的各家 Agent，把写文档、画界面、真机调试、上线验收和手机遥控收在同一个软件里。上下文留在一个地方，你也不用来回切软件。",
    },
    "remote-control": {
      metaTitle: "远程控制 — 手机与多设备操控本机 Agent",
      metaDescription:
        "登录同一个 Bottega 账号即可自动互联。用手机派活、批准本机命令、双端同步查看 Canvas 画布与真机模拟器，文件与执行始终留在本机。",
      label: "远程控制",
      menuCopy: "让 Mac 继续工作，随时用手机或平板查看进度。",
      title: "离开工位，用手机和另一台电脑继续推进本机任务。",
      deck: "登录同一个 Bottega 账号即可自动互联。出门在外用手机派活、批准本机命令、同步看对话与 PR 进展，背后依然运行在你电脑已登录的 Agent CLI 与本地文件上。",
      rows: {
        bridge: {
          title: "手机派活与命令审批，不等回到桌前",
          body: "和 AI 干活，大半时间是电脑埋头跑几分钟、等你点一下确认。倒杯水、通勤路上或靠在沙发上，打开手机就能发任务、批准本机命令、看实时文件改动与单测结果。",
        },
        canvas: {
          title: "电脑上的 Canvas 画布，手机上同样能看能评",
          body: "设计方案不用等到回到工位再拍板。PC 端打开的 Canvas 多屏画布会实时同步到手机，并专门针对移动端做了单屏聚焦、手势缩放与底部切换适配，手机上的浏览与交互体验和 PC 保持一致。",
          mobileSubtitle: "Saved · 画板 3 / 3",
        },
        device: {
          title: "电脑跑着的真机模拟器，手机上直接触控调试",
          body: "电脑里启动的 iOS 与 Android 模拟器不再只能守着显示器测。手机端专门适配了远程设备画面与悬浮控制栏，可直接触控操作，并支持返回主屏、多任务切换、刷新画面、iOS 旋转、Android 返回以及多台模拟器快速切换。",
        },
        relay: {
          title: "Connect 仅做实时转发，文件始终留在本机",
          body: "开启远程连接不需要把代码库或聊天记录上传云端托管。Bottega Connect 保护传输通信并经由隧道直达你的电脑，不对对话和项目文件做中心化存储；同局域网下自动优先直连，关闭 Connect 仍可纯本地运行。",
        },
      },
      faq: {
        title: "关于远程控制的常见问题",
        subtitle: "全部答案直接展开，不用逐条点开查看。",
        filterLabel: "按主题查看 FAQ",
        allTab: "全部",
        groups: [
          {
            id: "connection",
            title: "连接与设备",
            items: [
              {
                question: "需要配置公网 IP、端口映射或自建 VPN 吗？",
                answer:
                  "不需要。在电脑和手机上登录同一个 Bottega 账号即可自动组网。两台设备同处一个局域网时优先直连本机，出门切到 5G 或咖啡馆 Wi-Fi 时自动无感切到 Connect 隧道。",
              },
              {
                question: "除了发消息和批命令，手机和平板还能做什么？",
                answer:
                  "支持发送语音笔记与排队消息调序；还可以在聊天卡片里直接审阅并合并 PR、查看和编辑 Base 表格、同步浏览 Canvas 画布与触控电脑运行的模拟器，以及通过安全回环隧道远程预览本机 localhost 网页。",
              },
            ],
          },
          {
            id: "security",
            title: "安全与隐私",
            items: [
              {
                question: "中继会存储我的代码或聊天记录吗？",
                answer:
                  "不会。对话、代码和项目文件始终保存在你自己的电脑本地。Bottega Connect 保护传输中的通信、仅做实时转发，不对对话和项目文件做中心化存储；产品本身零遥测。",
              },
              {
                question: "新设备连接怎么把关？手机遗失怎么办？",
                answer:
                  "每台设备持有独立 DPoP 身份密钥，可在设置里开启「新设备首次连接需本机审批」。手机遗失时，可在已联网的电脑上登出该设备以撤销其 Connect 会话及在线同账号主机权限；若有离线或不可写主机未完成撤销，请留意页面提示并在主机恢复在线后重试，独立手动配对会话也需在对应主机上单独撤销。",
              },
            ],
          },
          {
            id: "plans",
            title: "试用与方案",
            items: [
              {
                question: "在自己的电脑上本地使用 Bottega 需要付费吗？",
                answer:
                  "不需要。本地使用永久免费，包括全部 Agent、App、Base 视图和编辑器。通过 Bottega Connect 用手机或其他设备远程控制你的电脑，需要免费试用或方案，在任何网络下都一样，包括家里的 Wi-Fi。",
              },
              {
                question: "一个方案包含几台电脑？会自动续费吗？",
                answer:
                  "方案决定几台电脑可以打开远程控制：Basic 1 台，Pro 3 台。手机、平板和只用来控制其他电脑的电脑不计入。免费试用 7 天，最多 3 台电脑，不用绑卡。方案买一次，有效期一年，从付款那一刻起算，不会自动续费。",
              },
            ],
          },
        ],
        contactTitle: "想了解完整的方案内容和价格？",
        contactDescription:
          "查看 Free、Basic 和 Pro 各包含什么，以及定价常见问题，也可以随时写信给我们。",
        contactCta: "查看定价方案",
      },
    },
    "review-ui": {
      metaTitle: "Review UI — 真实界面交互式离线验收地图",
      metaDescription:
        "在 Bottega 对话中输入 /review-ui，驱动真实浏览器与手机模拟器走完主路径与异常分支，生成浅深双色 UI Journey 验收地图与诚实证据清单。",
      label: "Review UI",
      menuCopy: "用离线验收地图验证真实界面",
      title: "跑一遍真实界面，把验收变成一张可回看的地图。",
      deck: "不懂代码，也能一眼确认每个页面和异常状态是否真的正常。在对话框输入 /review-ui，Bottega 会驱动内置浏览器或手机模拟器走完真实流程，交付离线可缩放的交互式验收地图与诚实证据清单。",
      pillars: [
        {
          title: "绝不造假、绝不滤镜伪造深色",
          body: "每张截图都来自真实运行的 Browser 面板或 iOS / Android 模拟器；未实现页面绝不硬画占位图，深色真图必须切换真实外观拍摄。",
        },
        {
          title: "写明测过什么，也写明没测什么",
          body: "自动记录源码 commit、设备分辨率、语言、是否使用 Fixture 数据，以及因环境限制未能验证的路径。",
        },
        {
          title: "默认只读验收，离线永久可回看",
          body: "验收过程默认不改动业务代码；生成的离线单包保存在 .bottega/ui-reviews/，零外部请求即可随时打开复查。",
        },
      ],
      stories: [
        {
          eyebrow: "真机与浏览器实跑",
          title: "驱动真实界面，成对截取浅色与深色画面。",
          body: "Agent 使用内置 Browser 面板与 Device 面板真实点击、输入、切换外观并保存截图。若产品同时支持浅深双色，验收地图可整张画布一键切换对比。",
          points: [
            "覆盖桌面 Web、响应式窄屏以及 iOS / Android 模拟器",
            "自动校验每张截图的尺寸与 SHA-256，防止图文错配",
          ],
        },
        {
          eyebrow: "主路径与异常分支",
          title: "正常流程一眼看清，异常与边界分支按需展开。",
          body: "体验问题最常出现在空状态、校验失败、弱网超时和权限拒绝。Review UI 把主路径横向铺开，把所有异常分支折叠挂在对应节点下方，既干净又不遗漏。",
          points: [
            "自动计算非重叠网格排版，支持平滑缩放与键盘跳转",
            "遇到未跑通的坏状态绝不掩盖，如实截图并记录原因",
          ],
        },
        {
          eyebrow: "诚实证据清单",
          title: "分清「确实测通」与「环境所限没测到」。",
          body: "Review UI 强制把验收结果拆成已验证、未验证、环境限制与录制来源四栏，并同步输出可读的 REVIEW.md 与结构化 journey.json，让你一眼看懂真实把握度。",
          points: [
            "标明是否使用本地 Fixture，避免把模拟数据当线上环境",
            "发现瑕疵直接在对话里指着节点发回修复，修完再复验",
          ],
        },
      ],
    },
    apps: {
      metaTitle: "用 AI Agent 构建与安装应用",
      metaDescription:
        "把 Agent 的成果变成自带界面、本地数据和明确权限的专用应用。内置设计画布、开发看板、记账工具和健身日志。",
      label: "Apps",
      menuCopy: "按你的需求生成的专用应用",
      title: "把 Agent 的成果，变成长期可用的应用。",
      deck: "每个 App 都拥有专属界面、本地数据和清晰权限，让好用的工具不再困在聊天记录里。",
      screenshot: {
        alt: "Bottega Apps 库，其中已安装的 Bottega Design Canvas 标记为 Ready",
        caption: "已安装的 App 固定在 Apps 库中，状态清晰，随时一键打开。",
      },
      sections: [
        {
          heading: "围绕具体任务定制",
          paragraphs: [
            "不是千篇一律的通用面板——每个 App 都有为当前任务量身打造的界面和本地数据，需要调整时随时在旁边的对话里交给 Agent。",
            "产品开箱附带四款应用：设计画布、开发看板、支出追踪器与健身日志。",
          ],
          points: [],
        },
        {
          heading: "界面与数据实时相连",
          paragraphs: [
            "每个 App 都直接连接底层的 Base 数据：你在专属界面里操作，Agent 用同一套数据帮你记录、查询和汇总。",
          ],
          points: [
            "设计画布：渲染交互式 HTML 方案，并把带编号的视觉批注直接发回对话。",
            "开发看板：把实现任务与评审意见保存为清晰的结构化记录。",
            "支出追踪器：把日常一句话记账自动整理成账本与消费图表。",
            "健身日志：记录训练组数，自动生成肌群负荷热力图。",
          ],
        },
        {
          heading: "权限清晰可控",
          paragraphs: [
            "每个 App 在使用前都会明确声明所需权限（读取、新增、修改、删除或附件），经你确认后才会生效。",
            "分享可复用的 App 时，绝不会夹带你的本地凭据或私人工作区文件。",
          ],
          points: [],
        },
      ],
    },
    customizable: {
      metaTitle: "通过 AI 对话定制应用",
      metaDescription:
        "在 Bottega 中直接通过对话修改任何可编辑应用的界面、字段或逻辑，在同一个工作台内完成代码更新与重建。",
      label: "可定制",
      menuCopy: "直接对话就能修改应用",
      title: "直接对话，随时改造你的应用。",
      deck: "想加新视图、新字段或改样式？在 Bottega 里点开编辑，用自然语言告诉 Agent 怎么改，修改并重新构建一步完成。",
      screenshot: {
        alt: "Bottega Design Canvas 详情页，包含 App 与 Data 标签、设置、Chat 和更多操作菜单",
        caption: "应用详情页把界面、底层数据、设置与源码编辑集中在一个清晰入口里。",
      },
      sections: [
        {
          heading: "怎么造的，就怎么改",
          paragraphs: [
            "在任意可编辑应用的菜单里点「编辑应用」，Bottega 会直接打开绑定源码的 Agent 对话。",
            "像平时聊天一样描述你想加的功能或修改，选中的 Agent 会在工作区内改好代码并自动重新构建。",
          ],
          points: [],
        },
        {
          heading: "使用与修改彼此隔离",
          paragraphs: [
            "日常使用和修改源码分别在独立的对话里进行，普通操作请求绝不会误改应用代码。",
          ],
          points: [
            "使用对话专注处理当前应用和数据记录。",
            "编辑应用打开独立的源码项目，改动安全可控。",
            "数据访问权限始终严格限定在已安装的应用内。",
          ],
        },
        {
          heading: "透明源码，不是黑箱",
          paragraphs: [
            "你可以随时查看版本历史、打开工作台、导入更新或通过 GitHub 分享，整个生命周期一目了然。",
            "只有真正具备可编辑源码的应用才会显示编辑入口，绝不把定制藏在黑箱重新生成后面。",
          ],
          points: [],
        },
      ],
    },
    base: {
      metaTitle: "Base：用 AI 管理本地数据与六种视图",
      metaDescription:
        "通过 AI 对话在 Bottega Base 中创建、整理和查询本地数据。用表格、列表、看板、图表、画廊和地图查看同一份记录，跨对话和 Agent 复用。",
      label: "Base",
      menuCopy: "和 Agent 一起整理、查看数据",
      title: "让对话里的信息，沉淀为可用数据。",
      deck: "Base 是你和所有 Agent 共享的本地数据空间。在对话中记录和提问，再用六种视图随时切换查看同一份数据。",
      sections: [
        {
          heading: "想记什么，说一句就行",
          paragraphs: [
            "记账、管库存还是理任务，直接告诉 Agent 或丢进一张票据，它会自动在 Base 里建表写记录；追问“这个月花了多少”也能立刻汇总回答。",
          ],
          points: [],
        },
        {
          heading: "一份数据，六种实时视图",
          paragraphs: [
            "表格、列表、看板、图表、画廊、地图自由切换，不用复制数据——六种视图始终同步同一份本地记录。",
          ],
          points: [
            "随时筛选、排序和分组，快速聚焦重点。",
            "支持公式计算与跨表关联字段。",
            "支持图片/票据附件，并可查看记录修改历史。",
            "随时导入导出 CSV、JSON、XLSX 文件。",
          ],
        },
        {
          heading: "跨对话、跨 Agent、跨应用复用",
          paragraphs: [
            "一张 Base 可以只归单个对话，也可以作为项目共享数据供所有 Agent 读写——今天用 Claude 记下的内容，明天换 Codex 照样直接用。",
            "App 也能直接围绕 Base 打造专属界面，每次读写都有独立权限与冲突检查保护。",
          ],
          points: [],
        },
        {
          heading: "本地备份，简单直接",
          paragraphs: [
            "所有数据保存在你指定的本地文件夹里。完全退出 Bottega 后复制整个文件夹就是完整备份，也可在「设置 › 通用 › 移动文件夹」随时迁移位置。",
            "如需多设备使用，请使用 Bottega Connect，避免直接放在 iCloud Drive、Dropbox 或 OneDrive 等网盘同步目录中。",
          ],
          points: [],
        },
      ],
    },
    allInOneArticle: {
      blogCta: "阅读博客《为什么 Bottega 要做 All-in-one》",
      reviewUiLink: "了解 Review UI",
      baseLink: "了解 Base",
      steps: [
        {
          title: "换模型不换对话，分工接力都顺手。",
          paragraphs: [
            "不同模型各有强项：先让 Claude 画界面、再切 Codex 写代码、换另一个模型做审查，都在同一条对话里接力完成，不用切软件，上下文也不会断。",
            "做到一半触发某家套餐限额时，直接切到你订阅的另一家继续往下做，不用干等重置，把同时买的每份订阅都真正用满。",
          ],
          points: [
            "按各家所长分工接力：画界面、写代码、做审查都在同一条对话里",
            "单一套餐触顶不中断，换个有额度的订阅立刻接上",
            "同时买的几份订阅都能用满，不再一份超额、另一份闲置",
          ],
        },
        {
          title: "先写清需求，再让 AI 动手。",
          paragraphs: [
            "跟 AI 聊半小时定下的规则，在别的工具里全沉在长对话里，搬去外部文档软件 AI 又读不到最新版本。在 Bottega 里，结论直接落成对话旁的可编辑文档，哪一句含糊就划词留批注让 AI 当场改。",
            "文档存在你的本地项目里，后续画界面、写代码、做验收都会自动读这份定稿；就算原对话早已归档，随时点开文档依然能一键唤回对话接着改。",
          ],
          points: [],
        },
        {
          title: "先定好设计，再改代码。",
          paragraphs: [
            "纯靠文字让 AI 改界面，你脑子里的画面和它写出来的常常差很远。在 Canvas 画布里，AI 直接读需求文档出图：大改版可以一次并排对比三种视觉方向，复杂流程也能把每一步横向排开。",
            "项目里有 DESIGN.md 还会默认沿用你的设计规范，不会画出风格跑偏的稿子。哪里不顺眼直接点画面留批注，确认后再让 AI 照着写代码。",
          ],
          points: [],
        },
        {
          title: "改完马上看效果，看完立刻改。",
          paragraphs: [
            "写完代码不用再切去浏览器或模拟器，发现遮挡还要截屏、画红圈、写小作文解释哪里歪了。内置浏览器和手机模拟器就开在聊天右侧，还能同时并排打开 iOS 和 Android 模拟器对照着测。",
            "看到不对的地方，直接在网页里点选元素告诉 AI 怎么改，或者在截图上顺手画个箭头标一句发回去，改完当场就能再试一遍。",
          ],
          points: [],
        },
        {
          title: "上线前走完每个角落，不把问题留给用户。",
          paragraphs: [
            "单测全绿不代表真机没毛病，最容易翻车的恰恰是断网重试、空列表和深色模式。输入 /review-ui，Agent 会驱动真实浏览器和模拟器一步步点完主路径与异常分支，成对截取浅深双色真图。",
            "全程只读不改业务代码，最后交给你一张离线可缩放的验收地图和诚实证据清单，测通了什么、受环境限制没测到什么写得清清楚楚。",
          ],
          points: [],
        },
        {
          title: "换哪个 AI，数据和作品都在。",
          paragraphs: [
            "在别的软件里，调研数据、容量测算和进度表聊完就散了，换个模型还得重来。Bottega 把结构化数据存在项目本地 Base 里，今天 Claude 记下的内容，明天换 Codex 照样直接读、直接算，顺手就能生成电子表格和 Slides 评审 PPT。",
            "所有 Base 表格、文档、画布和 PPT 都收在「创作空间」里，跨项目按整页缩略图一眼找到，点一下就能拉回对话继续改。",
          ],
          points: [],
        },
        {
          title: "从 Issue 到合并 PR，不用切去浏览器。",
          paragraphs: [
            "不用在 GitHub、Linear、Jira 和聊天窗口之间来回复制链接。Bottega 把跨项目的 Issue 和 PR 直接收进工作台，你可以按项目和状态筛选待办，点开一条 Issue 就能关联对话交给 Agent 实现，也能在独立 Git worktree 里检出 PR，不打断手头正在改的分支。",
            "Agent 提完 PR 后，聊天里会直接出现可展开的 PR 卡片：CI 检查进度、按优先级整理的待处理评审意见和变更统计一目了然。遇到报错或评审意见，点一下就能让 Agent 接着修；全部通过后，还可以按变更导览核对改动并直接完成合并。",
          ],
          points: [
            "跨项目追踪 GitHub、GitLab、Linear 与 Jira 的 Issue 及关联对话",
            "聊天内展开 PR 卡片查看检查与评审意见，一键修复或合并",
            "支持变更导览、代码差异与独立 worktree 检出",
          ],
        },
        {
          title: "离开工位，手机照样推进本机任务。",
          paragraphs: [
            "和 AI 干活，大半时间是电脑埋头跑几分钟、等你点一下确认。倒杯水、通勤路上或靠在沙发上，打开手机就能发任务、批准命令、看实时代码改动，还能调整排队消息顺序或直接发语音笔记。",
            "在 iPad 和折叠屏上还能一边看对话一边审 PR、看 Base 或实时预览；多台电脑间也能直接「关联并移动」接力同一条对话，文件与执行始终留在你自己的电脑里。",
          ],
          points: [],
        },
      ],
    },
  },
  demo: {
    chrome: {
      newThread: "新建会话",
      apps: "Apps",
      settings: "设置",
      usage: "用量",
      noProject: "无项目",
      working: "运行中",
      needsInput: "待输入",
      done: "完成",
      settled: "已收尾",
      ledger: "账本",
      analysis: "分析",
      date: "日期",
      amount: "金额",
      category: "分类",
      note: "备注",
      sum: "合计",
      ready: "已就绪",
      appTab: "应用",
      dataTab: "数据",
      askAnything: "问任何问题",
      approveForMe: "替我批准",
      currentAgent: "当前 Agent：{name}",
      currentModel: "当前模型：{name}",
      recommended: "推荐",
      anotherApproach: "都不合适；告诉 Agent 另一种方案",
      workedFor: "工作了 {duration}",
      ageNow: "刚刚",
      ageMinutes: "{count} 分钟",
      ageHours: "{count} 小时",
      ageDays: "{count} 天",
      device: "MacBook Pro",
    },
    sidebarFooter: {
      ringAriaLabel: "{agent} 用量：剩余 {left}%",
      usageDialogLabel: "Agent 用量详情",
      usageListLabel: "Agent 用量",
      updatedJustNow: "刚刚更新",
      leftPercent: "{left}% 剩余",
      close: "收起",
      window5h: "5 小时窗口",
      window7d: "7 天窗口",
      windowSession: "会话窗口",
      windowWeekly: "每周配额",
      resetsIn: "{duration} 后重置",
      paceUnder: "低于预期",
      paceOn: "进度正常",
      paceAhead: "略超进度",
      settingsTitle: "工作台设置",
      appearance: "外观主题",
      light: "浅色",
      dark: "深色",
      sidebarQuota: "侧栏配额",
      agentRings: "Agent 环形进度",
      approvals: "操作审批",
      privacy: "本地隐私",
      privacyValue: "零遥测 · 仅存本机",
      shortDurations: {
        codex5h: "3小时18分",
        codex7d: "4天12小时",
        antigravity5h: "2小时40分",
        antigravityWeekly: "5天",
        claudeSession: "1小时52分",
        claudeWeekly: "3天6小时",
      },
      durations: {
        codex5h: "3 小时 18 分钟",
        codex7d: "4 天 12 小时",
        antigravity5h: "2 小时 40 分钟",
        antigravityWeekly: "5 天",
        claudeSession: "1 小时 52 分钟",
        claudeWeekly: "3 天 6 小时",
      },
    },
    model: {
      search: "搜索模型…",
      noModels: "未找到模型",
      favorites: "收藏",
      showMore: "显示更多",
      showLess: "收起",
      speed: "响应速度",
      model: "模型",
      effort: "推理",
      switchFollowUpAsk: "换 Opus 5 接着这条对话，顺手把卡片间距和对比度再润色一下。",
      switchFollowUpReply: "已接上当前上下文——收紧了卡片层级，并提高了离线标记的对比度。",
      efforts: {
        low: "轻量",
        medium: "中等",
        high: "高",
        xhigh: "极高",
        max: "Max",
        ultra: "Ultra",
      },
    },
    apps: {
      items: [
        { name: "设计画布", description: "把想法整理成可编辑的视觉画布" },
        { name: "开发看板", description: "规划开发任务、进度与发现" },
        { name: "支出追踪器", description: "记录支出，查看分类与消费趋势" },
        { name: "健身日志", description: "记录训练，查看肌群负荷" },
      ],
    },
    baseViews: [
      { name: "表格视图", tab: "表格", blurb: "类型化列、排序、筛选，以及任意列汇总" },
      { name: "图表视图", tab: "图表", blurb: "分类占比与每日支出" },
      { name: "画廊视图", tab: "画廊", blurb: "把附件列显示为缩略图" },
      { name: "地图视图", tab: "地图", blurb: "把位置列显示为图钉" },
    ],
    ledger: {
      categories: ["交通", "设备", "杂货", "健康", "外出就餐"],
      notes: [
        "滴滴，机场行程",
        "Apple Store",
        "盒马鲜生",
        "健身房，季度",
        "博多一幸舍拉面",
        "高铁",
        "社区市场",
        "团队午餐",
        "机场快线",
        "周末采购",
        "显示器支架",
        "咖啡，两杯",
        "药房",
        "地铁充值",
        "机械键盘",
        "盒马鲜生",
        "深夜面条",
        "牙医",
      ],
      categoryShare: "分类占比",
      dailySpend: "每日支出",
      topExpenses: "金额最大的几笔",
      receipt: "票据",
      location: "位置",
      where: "地址",
      label: "标签",
    },
    kanban: {
      tabs: ["任务", "发现", "全部"],
      lanes: ["进行中", "评审", "完成"],
      task: "任务",
      source: "来源",
      doc: "文档",
      titles: [
        "把设置面板移到 Agents 下",
        "为 CLI 导入路径补集成测试",
        "审计自动更新流程",
        "在文档中解释 ACP 握手",
        "重命名 /settings/backends 且不破坏书签",
        "把 onboarding 文案缩到 42 个词",
        "定义安装协议",
        "拆分发布身份与获取源",
        "发布 0.2.0 更新说明",
      ],
    },
    canvas: {
      live: "实时",
      focus: "聚焦",
      directions: "方向",
      compare: "比较",
      browse: "浏览",
      element: "元素",
      region: "区域",
      desktop: "桌面",
      tablet: "平板",
      mobile: "手机",
      fit: "适合",
      anchors: "锚点",
      selectedCount: "已选 {count} 个",
      stale: "已过期",
      clear: "清除",
      addToChat: "添加到 Chat",
    },
    fitness: {
      trainingRecord: "Fitness Log · 训练记录",
      title: "覆盖，而非指导",
      subtitle: "只统计已完成的组。通过使用 Chat 或数据表记录和修正条目。",
      revision: "修订版本",
      createPlan: "创建训练计划",
      coverage: "覆盖",
      heatmap: "肌群热力图",
      body: "身体",
      male: "男性",
      timeRange: "时间范围",
      last30Days: "最近 30 天",
      front: "正面",
      back: "背面",
      intensity: "覆盖强度",
      offlineCatalog: "离线目录 · 1324 个动作",
      exerciseCatalog: "动作目录",
      clearFilters: "清除筛选",
      search: "搜索",
      searchHint: "名称、别名、肌群或器械",
      bodyPart: "身体部位",
      muscleRegion: "肌群区域",
      equipment: "器械",
      all: "全部",
      exercises: "1324 个动作",
      showing: "显示 1–24",
      groups: ["胸部", "大腿", "背部", "肩部", "手臂"],
    },
    widgets: {
      limits: "AI 额度",
      usage: "AI 用量",
      spend: "本月支出",
      streak: "连续训练",
      leftInWindow: "本窗口剩余",
      today: "今天",
      tokens: "Token",
      estimatedCost: "估算费用约 {cost}",
      inMonth: "9 月至今",
      month: "9 月",
      streakUnit: "天连续",
      days: "天",
    },
    artifact: {
      title: "Bottega 官网 · 首页设计",
      viewCanvas: "查看画布",
      closeCanvas: "关闭画布",
      viewDesign: "查看方案",
      artboard: "画板",
      page: "第 {number} 页",
      askAgent: "询问 Agent",
      zoom: "画布缩放",
      play: "试玩",
      stop: "停止",
      feedback: "在画布上选好方案、写下评论，再点“发送给 Agent”。",
      boards: {
        desktop: { title: "桌面首页", description: "首屏并排展示桌面工作区和手机预览。" },
        mobile: { title: "移动端首页", description: "用单列布局保留清晰的产品预览。" },
        dark: { title: "深色首页", description: "沿用产品深色配色和 onboarding 背景。" },
      },
    },
    heroArtifact: {
      title: "Weekend Atlas · App screens",
      viewDesign: "查看界面",
      feedback: "在界面上留评论，再选择「发送给 Agent」，我就按评论修改。",
      boards: {
        explore: { title: "Explore", description: "搜索附近路线，用筛选标签和路线卡片快速浏览。" },
        trail: {
          title: "Trail",
          description: "等高线地图、距离与爬升指标、路况说明和开始徒步按钮。",
        },
        saved: { title: "Saved", description: "按已走过或想去筛选收藏的路线清单。" },
      },
    },
    chats: {
      mobileAppDesign: {
        title: "设计移动端 App",
        ask: "为 iPhone 设计 Weekend Atlas App：Explore、Trail 和 Saved 三个界面。",
        trace: [
          "整理 Weekend Atlas 的路线内容与配色方案",
          "在画布上制作 Explore、Trail 和 Saved 三个界面",
        ],
        reply: "三个界面都放在画布上了。点「试玩」可以从 Explore 点进一条路线。",
        status: "正在完善应用界面",
      },
      websiteDesign: {
        title: "设计 Bottega 官网",
        ask: "用产品预览做首屏，把下载入口放在显眼的位置。",
        trace: ["检查官网结构和 App 品牌样式", "在画布上制作三张首页稿"],
        reply: "首页稿已在画布就绪，点“试玩”可以体验主题切换。",
        status: "正在完善首页",
      },
      settingsPanel: {
        title: "迁移设置面板",
        ask: "把后端设置移到 Agents 下，同时保留 deep link。",
        trace: ["读取 components/settings 中的 9 个文件", "找到 12 个调用点"],
        reply: "有三种做法，差别只在用户已经保存的链接会怎样。",
        bullets: [
          "12 个调用点无论如何都只是机械修改。",
          "真正不能机械决定的是两个 deep link 和 command palette 入口。",
          "所以问题其实是：你想对旧链接作出什么承诺。",
        ],
        question: {
          eyebrow: "Main Agent · 路由策略",
          text: "旧设置路由已被加入书签。该怎么迁移？",
          options: [
            { label: "保留重定向", description: "旧路径跳到新路径，书签与 palette 仍能到达。" },
            { label: "直接重命名", description: "目录最干净，但所有已保存链接都会失效。" },
            { label: "保留两个版本", description: "本版同时提供两套路由，在 0.3.0 删除旧路由。" },
          ],
        },
      },
      changelog: {
        title: "起草更新日志",
        ask: "汇总本周 merge，写成更新日志页面。",
        trace: ["读取 24 条 commit message", "编辑 docs/changelog/README.md"],
        reply: "六条。本周读起来是一段完整故事，而不是 merge 清单。",
        bullets: [
          "六条，最新优先，每条一行。",
          "两项内部重构合并在一起——仓库之外没人感受到它们。",
          "日期使用绝对值，不用相对时间：更新日志会在数月后被阅读。",
        ],
      },
      importTests: {
        title: "覆盖 CLI 导入路径",
        ask: "为导入现有 CLI session 增加集成测试。",
        trace: ["读取导入模块", "运行 48 个测试"],
        reply: "全部通过，而且此前没有测试的一条路径现在有了。",
        bullets: [
          "48 个测试通过，包括 4 个新增用例。",
          "畸形 session 文件现在让导入失败，而不是让 App 崩溃。",
          "Fixture 与模块放在一起，下一位读者可以直接找到。",
        ],
      },
      onboarding: {
        title: "精简 Onboarding 文案",
        ask: "首次启动页像一本手册。把它精简到第一次 Chat 前真正需要的内容。",
        trace: ["读取 4 个 Onboarding 页面", "编辑 5 种语言的 onboarding.ts"],
        reply: "删掉的每句话，界面本身都已经说过。",
        bullets: [
          "从 140 词缩到 42 词。",
          "权限说明移到真正选择权限的位置。",
          "五种语言全部重写，不从英文机器翻译。",
        ],
      },
      updatePath: {
        title: "审计更新路径",
        ask: "走查自动更新流程，找出下载一半的 Release 会把人卡在哪里。",
        trace: ["追踪 3 个更新状态", "运行更新器测试套件"],
        reply: "有一个真实漏洞，而且网络不稳时正会撞上。",
        bullets: [
          "一个真实漏洞：安装中断后按钮会永远显示正在安装。",
          "其他状态都能在重启时恢复——下载会从自己的 ledger 继续。",
          "建议：安装进程缺失应视为失败阶段，而不是等待中。",
        ],
        status: "正在读取 electron/main/updater.ts",
      },
      settingsRoutes: {
        title: "重命名设置路由",
        ask: "把 /settings/backends 改成 /settings/agents，同时不破坏任何书签。",
        trace: ["找到 12 个调用点", "编辑 12 个文件"],
        reply: "所有地方都已重命名，书签毫无察觉。",
        bullets: [
          "重命名 12 个调用点，没有使用搜索替换。",
          "旧路由保留重定向，书签与 palette 仍能到达。",
          "路由测试全绿。",
        ],
      },
      iconGrid: {
        title: "比较两套图标网格",
        ask: "侧栏图标看起来比 Composer 偏了一个像素。哪套网格错了？",
        trace: ["测量 14 个图标槽", "读取 sidebar-row.tsx"],
        reply: "两套网格都没错。看起来的错位，是刻意留出的 1px 空气。",
        bullets: [
          "两套网格都没错——槽位都是 16px。",
          "侧栏在槽中放 14px 标记，Composer 图标填满槽位。",
          "你看到的是槽位，而不是图标。",
        ],
      },
      acp: {
        title: "解释 ACP 握手",
        ask: "说明从启动 CLI 到收到第一个 token 之间发生了什么。",
        trace: ["读取 ACP session 模块", "追踪 6 条消息"],
        reply: "第一个 token 前有三次往返，此后全都进入同一条 stream。",
        bullets: [
          "initialize——client 声明自己能渲染什么。",
          "session/new——CLI 在你的工作目录中打开 session。",
          "session/prompt——从此之后都在同一 channel 上流式传输。",
        ],
      },
    },
    handoff: {
      chatTitle: "统一导航栏",
      userLabel: "你",
      request: "能把导航简化一下吗？桌面端和移动端都要好用。",
      reply: "我在 Canvas 里定好了布局。接下来让 Codex 实现，Kimi 同时检查移动端布局。",
      groupLabel: "{count} 个子 Agent",
      completed: "{count} 个已完成",
      reel: {
        replay: "重播协作演示",
        description: "Bottega 把任务交给 Codex 和 Kimi，然后在第三栏打开 Codex 的对话。",
      },
      inspector: { parent: "隶属于", completed: "已完成", close: "关闭子 Agent 详情" },
      tasks: {
        codex: {
          title: "实现导航栏",
          summary: "已按 Canvas 设计实现",
          intro: "我会按 Canvas 里的布局实现桌面导航，并检查键盘操作。",
          report:
            "已用 React 实现导航栏。选中、悬停和聚焦状态都符合设计，每个导航项都支持键盘操作。",
        },
        kimi: {
          title: "检查移动端布局",
          summary: "已检查窄屏菜单",
          intro: "我会检查窄屏上的菜单、触控区域和标签。",
          report: "菜单在 320 像素宽的屏幕上能完整显示。有一个较长的标签会换成两行，我建议缩短它。",
        },
      },
    },
    build: {
      canvas: {
        chatTitle: "设计移动端 App",
        request: "为 iPhone 设计 Weekend Atlas App：Explore、Trail 和 Saved 三个界面。",
        reply: "三个界面都放在 Canvas 上了。点 Play 可以从 Explore 点进一条路线。",
        link: "查看画布",
        feedback: "在界面上留评论，再选择“发送给 Agent”，我就按评论修改。",
        author: "你",
        comment: "每张卡片加一张照片，再写上走完要多久。",
        send: "发送给 Agent",
      },
      device: {
        chatTitle: "构建 iOS App",
        request: "按 Canvas 的设计实现 App，在 iPhone 上跑起来。",
        reply:
          "Weekend Atlas 已在 iPhone 18 Pro 上运行。我依次点过 Explore、Trail 和 Saved，修了两处：",
        fixes: ["底部面板不再挡住路线。", "过长的路线名会换行，不再被截断。"],
      },
      browser: {
        chatTitle: "落地页",
        request: "启动落地页，在浏览器里打开。",
        reply: "已在 {url} 运行，并在浏览器面板里打开。点页面上任何地方，告诉我要改什么。",
        note: "用 App 里的深绿色，把这个按钮做大一点。",
        tools: ["选择", "区域", "绘制", "擦除"],
        attach: "附加",
      },
    },
    docs: {
      docs: {
        chatTitle: "试点上线",
        request: "为路线试点写一份上线计划。",
        reply: "计划写在文档里了：先上六条路线、试点前要检查什么、怎么收集反馈。",
        link: "打开文档",
      },
      slides: {
        chatTitle: "试点 PPT",
        request: "把上线计划做成一份周五用的简短 PPT。",
        reply: "共三页：项目介绍、怎么找路线、首批六条路线。",
        link: "打开 PPT",
      },
      sheets: {
        chatTitle: "试点追踪",
        request: "用表格追踪试点路线。",
        reply: "六条路线，含距离、地形和照片数。合计在第 8 行，还有两条在计划中。",
        link: "打开表格",
      },
      base: {
        chatTitle: "八月开销",
        request: "把这些票据记进我的{table}。",
        reply: "已在 Base 的{table}里新增 16 行，合计 {sum}。下次任何 Agent 都能直接读到。",
        link: "打开表格",
      },
    },
    reviewUi: {
      chatTitle: "验收 Weekend Atlas",
      openMapLink: "打开验收地图",
      viewerTitle: "Weekend Atlas · 路线详情验收",
      viewerSubtitle: "iOS 26 · 离线单包",
      themeLight: "浅色画布",
      themeDark: "深色画布",
      evidenceLabel: "证据清单",
      verifiedBadge: "已验证",
      testedBadge: "已实测",
      chats: {
        journey: {
          request: "/review-ui 帮我跑一遍 Weekend Atlas 探索、详情与收藏流程，生成验收地图。",
          reply:
            "已在 iPhone 18 Pro 模拟器实跑 3 个主屏，成对保存浅/深截图并在右侧浏览器打开离线验收地图。",
        },
        branch: {
          request: "/review-ui 再检查弱网断连重试和收藏空状态，不要跳过异常态。",
          reply:
            "已展开 02 Trail 下的异常分支：弱网加载失败保留缓存并给出重试入口，收藏空状态正确引导回 Explore。",
        },
        evidence: {
          request: "/review-ui 整理一份证据清单，明确写清楚哪些测过、哪些没测到。",
          reply:
            "已输出 REVIEW.md 与 journey.json：实测 5 个状态通过 SHA-256 校验，真实扣款因无沙盒凭据标记为未验证。",
        },
      },
      screens: {
        explore: "首屏路线列表 · 402×874",
        trail: "详情与收藏 · 分支起点",
        saved: "收藏列表 · 离线缓存",
      },
      edges: ["点路线", "点收藏"],
      branchPill: "↳ 分支：弱网加载失败与重试 · 空状态（+2 节点）",
      branchMeta: "5 张真实截图 · 0 伪造",
      branchPanelTitle: "02 Trail · 异常与边界分支（已展开 2 项）",
      branchPanelTag: "诚实录制",
      branches: [
        {
          title: "弱网加载失败",
          body: "断网后保留已读海拔信息，顶部出现「网络中断 · 点击重试」条，不白屏。",
        },
        {
          title: "收藏夹空状态",
          body: "清空全部收藏后展示空态说明与「去发现路线」按钮，点击跳回 01 Explore。",
        },
      ],
      evidence: {
        title: "Evidence · 诚实证据清单",
        subtitle: "Weekend Atlas · commit 8d4f2a1 · iPhone 18 Pro (402×874)",
        fixtureBadge: "Fixture 数据",
        verifiedHeading: "已实测验证 (3)",
        verified: [
          "Explore → Trail → Saved 完整主路径点击与页面切换",
          "3 个主屏幕成对截取浅色 / 深色真图（零滤镜伪造）",
          "断网异常提示与一键重试恢复、收藏夹空状态引导",
        ],
        unverifiedHeading: "未验证与环境限制 (2)",
        unverified: "Apple Pay 真实扣款回调（本地缺少线上沙盒凭据）",
        limitation: "路线数据来自本地种子 Fixture，非线上实时天气接口",
        runtime: "runtime: Bottega Device Panel",
        checksum: "locale: zh-CN · SHA-256 已校验",
      },
    },
    baseVisual: {
      schemaLabel: "一张小票发进对话，Base 在旁边那一栏里记下的那一行",
      chatLedger: "记账",
      askReceipt: "帮我把这张小票记一下。",
      replyReceipt: "已记入——{row}。",
      typesLabel: "列类型",
      columnTypes: [
        "文本",
        "数字",
        "日期",
        "单选",
        "复选框",
        "链接",
        "位置",
        "附件",
        "公式",
        "关联记录",
      ],
      schemaCaption:
        "Base 是这条 Chat 的第三栏，不是另开的一扇窗。工具名都是产品自己的：base_describe 读列与当前 revision，base_insert_rows 按调用方给定的 id 写下这一行。这本账用掉下面十种列类型里的四种。",
      viewsLabel: "同一张 Base 在表格、列表、看板、地图、图表与画廊之间轮换",
      viewNames: ["表格", "列表", "看板", "地图", "图表", "画廊"],
      viewsCaption:
        "视图类型固定六种，不多不少：table、list、kanban、map、chart、gallery。页签底下没有一份是副本——每一种读的都是同样这十八行，外加一道筛选、一次排序和一点配置。看板按单选列分道，地图认位置列，画廊认附件列。",
      chatsLabel:
        "同一处工作区的三帧：一条 Chat 记下小票，行落进 Project Base，另一条 Chat 再从中读回月度总额",
      chatMonthly: "月度支出",
      askMonthly: "上个月一共花了多少？",
      replyMonthly: "{count} 笔，合计 {sum}。",
      baseOwner: "同一张 Project Base",
      noteFile: "小票丢给它——\n那一行由 Agent 写",
      noteStore: "行落在 Base 里，\n不在这条 Chat 里",
      noteReuse: "换一条 Chat 接着问",
      noteSame: "总数是从上面那些行\n里读回来的",
      chatsCaption:
        "同一处工作区的三帧，自上而下。手写之外的每一句都是产品原文：第一句回答点名的那一行，就是下面那张 Base 的第一行；最后一句回答里的总数，就是那张 Base 自己的汇总条——第二条 Chat 不是被告知答案，是读出来的。",
    },
  },
} satisfies CatalogShape<typeof en>;
