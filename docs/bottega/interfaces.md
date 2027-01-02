# 接口规范

> L3 | Parent: [Bottega](../../README.md)
> 状态: 开发依据。修改任何接口前先修改本文件。项目型安装的实现进度见 §17。
> [PROTOCOL]: Update this header when making changes.

本文件规定所有新增模块之间的契约。代码中的标识符、文件名、错误码使用英文，并与本文件一致。

文件浏览器在 `projects.listEntries` 指定 `directoryPath` 时可选传 `includeDetails: true`，获取各项的修改时间 `modifiedAtMs`（Unix 毫秒）及普通文件的大小 `byteLength`。只读取当前目录的直接子项。超大目录、符号链接或属性读取失败时可省略详情，客户端仍能显示并打开条目。

移动端设备听写时，录音器的 `getStatus()` 可返回 `preview: { stable: string, pending: string }`。每次返回的是当前完整预览，后续结果可以替换未定稿部分。预览只在当前录音中显示。松手后，只有最终识别结果可以写入原草稿。取消时丢弃预览和录音。电脑和云端转写仍只接收用户确认保留的完整录音。

Browser 预览的控制权通过预览串流连接传递。桌面原生预览可用 `controlsOnly=true` 订阅同一个连接的控制消息，网页画面由桌面绘制。拥有操作权限的观看者可以发送 `takeControl` 或 `stopAgent`。两者都将当前标签页交给该观看者。`stopAgent` 还取消该标签页正在运行的 Agent 操作，关闭其待处理网页对话框并停止其页面加载。其他标签页和聊天轮次独立运行。

后台命令的「停止」通过 `orchestration.stopBackgroundCommands` 提交对话 ID 和选中的任务 ID。主机通过 `backgroundCommandStop` 公布支持此操作的 provider。Codex 只终止已结束轮次中对应的终端。正在回复的轮次、待回答的问题和后来启动的命令继续运行。

会话详情通过只读的 `orchestration.getContextBreakdown` 查询当前对话和 provider 线程。支持 `reportsContextBreakdown` 的实例可以从现有会话返回分类、token 数、容量、压缩阈值和工具及记忆文件的数量。Claude Code 使用本地摘要。会话不可用或没有分类时返回 `null`，客户端沿用已记录的用量。手动压缩复用会话的 `/compact` 操作。

稍后处理的 `thread.snooze` 可以带 `snoozeNote`。主机把正文和寄出时间保存为线程的 `snoozeLetter`，不写入聊天消息或模型输入。访客收到的快照和实时事件都不含信件。定时唤醒沿用原定时间，手动唤醒记录实际送达时间。主机和客户端按相同规则判断侧聊和子任务是否需要用户处理。审批、新问题或运行失败提前唤醒对话时，置顶和完成操作保留已送达的信及唤醒时间。再次稍后处理会替换待签收的信，撤销稍后处理会丢弃它。关闭写信弹窗不发命令。

用户在送达后发送消息或回答提问，主机会同时签收留言。点击「收到」时，`thread.visit` 用 `acknowledgeLetterSentAt` 指定要签收的信，避免重复签收或误收下一封。主机把信和签收时间保存在原线程详情的 `snoozeReceipts` 中。回复触发的签收用 `beforeMessageId` 把信放在回复上方，手动签收按时间排列。重新打开时默认折叠。普通访问、后台代答、自动重试和自动压缩上下文都不会签收。送达前发消息只取消提醒。侧栏、访客、分叉线程、子任务和模型输入都不含已签收的信。

约定：

- "必须"表示实现和验收都要满足。
- `<repo>` 表示 fork 后的仓库根目录。文中的路径是 T3 v0.1.11（提交 `59651c1`）里的路径。
- TypeScript 片段是契约，不是实现。

## 1. 常量

| 名称           | 值                                 | 说明                                               |
| -------------- | ---------------------------------- | -------------------------------------------------- |
| 产品名         | `Bottega`                          |                                                    |
| 初始版本       | `0.1.0`                            |                                                    |
| 代码仓库       | `github.com/thinkingjimmy/bottega` | M0 关闭自动更新，M8 接入该仓库的 Release           |
| 许可           | MIT                                |                                                    |
| 应用 ID        | `app.getbottega.desktop`           | 必须与旧产品的 `com.jimmywong.bottega` 不同        |
| 主机数据目录   | `~/.bottega`                       | 取代 T3 的 `~/.t3`。环境变量 `BOTTEGA_HOME` 可覆盖 |
| 项目内隐藏目录 | `.bottega/`                        | 下文写作 `<project>/.bottega/`                     |
| MCP 服务名     | `bottega`                          | 取代 T3 的 `t3-code`                               |
| MCP 工具前缀   | `bottega_`                         |                                                    |
| 桥协议版本     | `1`                                | 消息字段 `bottega: 1`                              |
| SDK 全局对象   | `window.bottega`                   |                                                    |

注意：旧产品的资料库是 `~/Bottega`，其中也有一个 `.bottega` 目录。新产品不读取它。

## 2. 项目文件夹

```
<project>/
  .bottega/
    project.json          项目元数据
    data.db               项目数据库（SQLite，WAL 模式）
    base-index.json       Base 表目录和侧边栏入口（可重建）
    migrations/           表结构变更。文件名 NNNN_<slug>.sql
    backups/              迁移前的备份。文件名 data-<UTC 时间戳>.db。迁移成功后保留最近 10 个
    files/                附件。文件名 <sha256>.<ext>
    apps/
      <appId>/            工作文件夹。Agent 在这里修改
        app.json          App 清单
        index.html        入口
        ...               其他静态文件
    app-versions/
      <appId>/
        current           当前快照的目录名
        0003-<uuid>/      已发布的版本。工作文件夹在发布时的副本
          version.json    发布时间和来源
          app.json
          index.html
          ...
```

规则：

- 产品自己的文件放在 `<project>/.bottega/`。产品不主动修改用户的文件。App 只在用户操作时，在清单声明并且用户同意过的范围内写入。详见[项目 App 文件](#项目-app-文件)。
- 项目位于 Git 工作树内时，产品沿用已生效的仓库规则，或把 `.bottega/` 加入所属仓库的本地 `info/exclude`。创建目录、首次打开数据库或在应用内启用 Git 时，使用 Git 检查仓库规则和索引。检查排除用户级规则；遇到 macOS 未安装 Xcode Command Line Tools 的 Apple Git 桩退出码 `1` 时归类为校验失败，不误报 `.bottega/` 未被忽略。遇到冲突时，产品会提示用户修正规则。`.gitignore` 仍由用户管理。
- 添加已有文件夹时，如果该文件夹只读，仍可打开项目。数据库会在有写入权限后首次使用时初始化。
- `appId` 的格式：`^[a-z][a-z0-9-]{1,39}$`。

### 2.1 project.json

```json
{
  "version": 1,
  "name": "记账",
  "createdAt": "2026-11-20T08:00:00.000Z"
}
```

`project.json` 没有 `id` 字段。项目只有一个 ID：服务端的 `ProjectId`（T3 已有，保存在主机的状态数据库里）。本文件里所有的 `projectId` 都指它。

### 2.2 Base 表索引

`<project>/.bottega/base-index.json` 使用 UTF-8 JSON。格式为 `{ version: 1, migrationId, tables: [{ name, description, pinned }] }`，旧索引可以省略 `migrationId`。个人数据库使用同样的文件。服务端在打开数据库、迁移后和 Base 读取表结构时按项目锁原子更新索引，将已应用的迁移编号与入口一起保存。服务端根据 SQLite 中记录的改名和删除重放尚未应用到索引的变更，即使进程中断，重开后也能保留改名表的入口。目录查询只读该文件，缺失或无法解析时提示打开项目的 Base。索引不存行数据或行数。

### 2.3 托管的文件夹

T3 已经实现了这三种情况（`<repo>/apps/server/src/project/ManagedProjectFolders.ts`）。Bottega 复用它，只增加 `.bottega/` 的初始化。

| 情况             | 文件夹位置                                                | 来源                                       |
| ---------------- | --------------------------------------------------------- | ------------------------------------------ |
| 用户新建项目     | `~/.bottega/projects/<文件夹名>/`                         | `createNamedProject`                       |
| 不属于项目的对话 | `~/.bottega/scratch/<日期>-<首条消息的前几个词>-<短 id>/` | `folderForThread`                          |
| "个人"数据库     | `~/.bottega/scratch/.bottega/data.db`                     | 隐藏项目"No project"的数据库。见下面的说明 |

规则：

- 文件夹名由项目名称生成，只保留拉丁字母和数字。名称没有这些字符时（例如中文名称），文件夹名是 `project`，重名时是 `project-2`、`project-3`。用户看到的始终是项目名称，不是文件夹名。
- 新建项目必须在没有安装 Git 的主机上成功。有 Git 时沿用 T3 的做法（`git init` 加首次提交）。没有 Git 时只创建文件夹，不报错。
- T3 把"不属于项目的对话"实现为一个隐藏的项目，它的根目录是 `~/.bottega/scratch/`。"个人"数据库就是这个隐藏项目的数据库，不是一个新的概念，也没有单独的目录。
- 不属于项目的对话使用"个人"数据库。它的文件仍然写在自己的 scratch 文件夹里。

## 3. App 清单（app.json）

可选的 `supportedClients` 只接受 `desktop`、`web`、`mobile` 组成的非空、无重复数组。省略时保留原有运行范围。声明 `projectFiles` 的自建 App 仅支持桌面和 Web，省略 `supportedClients` 时默认支持这两端。显式声明只保留其中受支持的端，仅声明手机时无法发布。项目型安装包必须声明，当前宿主只支持桌面。实际可用端取声明与来源、宿主能力的交集。布局、设备名称、页面传参和项目权限不决定客户端类型。

```json
{
  "version": 1,
  "id": "expense-tracker",
  "name": "记账",
  "description": "记录每天的支出，并按类别汇总。",
  "icon": "wallet",
  "entry": "index.html",
  "tables": ["expenses"],
  "agent": {
    "permissionMode": "supervised"
  },
  "ai": {
    "functions": [
      {
        "name": "analyze_month",
        "description": "Summarize one month of expenses.",
        "prompt": "Summarize these expenses for {{month}}. Rows: {{rows}}",
        "input": {
          "type": "object",
          "properties": { "month": { "type": "string" }, "rows": { "type": "array" } },
          "required": ["month", "rows"]
        },
        "output": {
          "type": "object",
          "properties": { "summary": { "type": "string" }, "total": { "type": "number" } },
          "required": ["summary", "total"]
        }
      }
    ]
  },
  "sdk": "1"
}
```

| 字段                   | 必填 | 规则                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`              | 是   | 固定为 `1`                                                                                                                                                                                                                                                                                                                                                                                     |
| `id`                   | 是   | 与所在目录名相同                                                                                                                                                                                                                                                                                                                                                                               |
| `name`                 | 是   | 1 到 40 个字符                                                                                                                                                                                                                                                                                                                                                                                 |
| `description`          | 是   | 一句话，最多 200 个字符                                                                                                                                                                                                                                                                                                                                                                        |
| `icon`                 | 否   | 图标名（`globe`、`notebook-pen`、`wallet`、`file`、`file-text`）或应用包内 PNG 的相对路径（如 `assets/icon.png`）。PNG 须为正方形，边长不超过 256 像素，文件不超过 24 KiB。Bottega 不加载外部图标。缺失或无效时使用官方目录图标或 `app-window`。                                                                                                                                               |
| `entry`                | 是   | 相对路径，必须在 App 目录内                                                                                                                                                                                                                                                                                                                                                                    |
| `tables`               | 是   | App 使用的表名。可以为空数组。用于提示和 Base 的归类，不用于权限                                                                                                                                                                                                                                                                                                                               |
| `agent.permissionMode` | 否   | `supervised`（默认）或 `auto-accept-edits`。不允许 `full-access`                                                                                                                                                                                                                                                                                                                               |
| `ai.functions`         | 否   | App 可以调用的 AI 函数，最多 20 个。见第 11.1 节                                                                                                                                                                                                                                                                                                                                               |
| `sdk`                  | 是   | SDK 的主版本号                                                                                                                                                                                                                                                                                                                                                                                 |
| `network`              | 否   | 允许页面请求的外部 origin 的数组。只有内置 App 可以使用。Agent 生成的 App 带有这个字段时，校验失败                                                                                                                                                                                                                                                                                             |
| `panel`                | 否   | 独立打开时的第三栏。可选 `initiallyOpen` 设置首次展开状态，`tabs` 最多包含六个固定页签。每项指定 `title` 和唯一的 App 内部 `route`。                                                                                                                                                                                                                                                           |
| `browser`              | 否   | App 浏览器视图与受限卡片快照观察声明：`origin`（精确 HTTPS 源）、`startPath`、可选 `detailPaths`、`panelTitle` 及 `observe`（`paths`、`scope`、`items`、`exclude`、`allowedLinks`、`nodeMarkers`、`maxSnapshotBytes` ≤ 32KiB）。声明 `browser.observe` 的 App 强制启用无外链脚本的严格 CSP（移除 `esm.sh` 与 `cdn.jsdelivr.net`）及桌面端集中 `webRequest` 与前缀级 `will-frame-navigate` 守卫 |

独立打开的 App 默认收起第三栏。宿主按环境、项目和 App 保存用户的开关与宽度。收起、切换或最大化时保留页签。面板里的 App 使用 `surface: "panel"`，不再显示另一栏。浏览器和工具页由宿主管理，不创建对话，也不向 App 提供浏览器控制权或其他页签的数据。

桌面端的 `browser` 把 App 主界面固定在第三栏首个页签。网页和侧栏并排时仍可记录。主内容被覆盖、失焦、离开授权路径或进入详情时暂停卡片快照。网页中的外链由宿主根据用户点击和打开偏好处理。

`browser.observe.interactions` 可声明公开账号链接与点赞、书签及其反向操作的选择器。声明参与授权指纹。授权后，受限的 `browser.observe` 通道可收到 `account`、`opened`、`like`、`bookmark` 事件。只有主动进入目标详情并显示对应卡片后才发送打开事件。点赞和书签需同一账号、同一卡片上的控件切换到相反状态并保持稳定。该信号无法确认网站服务器的最终状态。详情页不提供卡片快照。

`browser.observe.thumbnails` 可声明一个精确 HTTPS 源和最多 16 个路径前缀，每个前缀指定 `avatar`、`image`、`video` 或 `card`。规则参与授权指纹。获得授权后，桌面端只为可见卡片生成缩略图。节点上的 `thumbnail` 包含 `kind` 和可选的 WebP `dataUrl`。每张卡片最多包含一个头像和四张预览图。声明 `thumbnails.cache: true` 后，桌面端可为图片和视频封面附上 `ref`。App 用 `await bottega.browser.readThumbnail(ref)` 按需读取清晰版 PNG 或 WebP 数据地址。缓存仅在同一台电脑、环境、应用和浏览器配置下可用。未命中时返回 `null`，App 继续显示随记录保存的小图。缓存不占用卡片的 32 KiB 上限。视频没有可用封面时仍可标记为视频。App 不接收原始图片地址和视频源。

内置 App 的 `id` 以 `bottega.` 开头，例如 `bottega.base`。这个前缀对 agent 生成的 App 是保留的。

### 3.1 工作文件夹与版本

用户使用的是已发布的版本。Agent 修改的是工作文件夹。两者分开。

原因：

- Agent 修改期间，用户继续使用上一个版本，不会看到改到一半的 App。
- 修改不满意时可以恢复到之前的版本。这不依赖 git。T3 的撤销（checkpoint）覆盖不到 App 的文件：它用 `git add -A` 收集文件，会跳过被排除的 `.bottega/`；项目不是 git 仓库时它不做任何快照。

规则：

- 版本编号是四位数字，从 `0001` 开始递增。
- 每份新快照使用独立的 UUID。同一个 App 删除后重建时也会生成新的快照地址。
- 静态文件路由（第 7 节）和 `apps.list`、`apps.get` 只读取 `current` 指向的版本。没有发布过的 App 不出现在列表里。
- `bottega_app_check`（第 9.2 节）检查的是工作文件夹。
- 内置 App 没有版本。它们由构建产物提供。

```ts
type AppVersion = {
  version: number;
  snapshotId: string; // Immutable snapshot ID used for restoration
  publishedAt: string; // UTC ISO 8601
  sourceThreadId: string | null; // 发布它的对话
  current: boolean;
};
```

发布的步骤，必须按此顺序：

1. 校验工作文件夹里的 `app.json`（第 3 节）。工作文件夹超过 50 MB 时返回 `too_large`。
2. 持有该 App 的跨进程发布锁后分配编号。把工作文件夹复制到本次发布专用的临时目录，写入 `version.json`，再改名为 `<编号>-<UUID>/`。复制时跳过 Finder 生成的 `.DS_Store` 文件。
3. 将新的快照目录名写入 `current`。先写临时文件，再改名。
4. 保留新快照、发布前正在使用的快照和其余最新的快照，共最多 5 份。完成版本清理后释放锁。
5. 清空该 App 的错误记录（第 6.5 节），广播 App 列表的变更。打开着的 App 重新加载。

恢复到一个版本的步骤：

1. 持有同一把跨进程发布锁，按 `snapshotId` 查找保留的快照。快照不可用时返回错误。准备该快照的工作文件副本（不包含 `version.json`），再更新 `current`。
2. 用准备好的副本替换工作文件夹。替换失败时恢复原有指针和工作文件夹。下一次修改从恢复后的版本开始，用户也可以切换到其他保留的版本。
3. 清空该 App 的错误记录，广播 App 列表的变更。

恢复不改变数据库。所以表结构只增加（第 9.2 节的规则）：旧版本的 App 仍然能在新的表结构上运行。

### 3.2 内置 App

内置 App 的文件在服务端的构建产物里，不在项目文件夹里。它的 `id` 以 `bottega.` 开头。

- 内置 App 对每个项目都可用，包括不属于项目的对话使用的那个隐藏项目。`apps.list` 和 `apps.get` 返回它时 `builtIn` 为 `true`。
- 内置 App 没有版本目录，不能发布、恢复或删除。`AppDetail.version` 为 0。`snapshotId` 是构建产物的内容哈希，所以产品更新后打开着的页面会重新加载。
- 静态文件、签名凭证、桥、三种打开方式与项目里的 App 相同。
- 内置 App 默认不固定到 sidebar。用户固定某个项目的内置 App 时，状态保存在该项目的 `.bottega/` 里。
- 只有内置 App 的清单可以有 `network` 字段（第 7 节）。
- 内置 App 用构建工具产出静态文件时，资源必须用相对路径引用。原因：App 的文件在带签名凭证的路径下提供。
- 服务端在启动时加载内置 App。它按顺序查找三个位置：静态文件目录下的 `built-in-apps/`、服务端打包文件旁边的 `client/built-in-apps/`（桌面开发版使用打包后的服务端，并且没有静态文件目录）、源码里的 `apps/base/dist`。三处都没有，或者构建产物不完整或无效时（缺少 `app.json`、清单无法读取或校验失败、清单的 `id` 不符、入口文件缺失），服务端跳过该 App，记录一条包含 App `id` 和原因的警告，其余功能照常启动。

## 4. 项目数据库

项目型安装的目标契约要求宿主按 `base-schema.json` 建立，逻辑名映射到固定的物理表和持久的来源标识。项目授权与表归属分别校验。只读查询、预取和订阅不创建库、目录、元数据或表。无表时保留内存状态，遇到同名无主表或归属冲突不能接管。自建 App 只访问普通表，普通对话的 Base 工具按既有权限只读查询专属表，宿主负责结构和任务结果回填。

### 4.1 文件与连接

- 文件：`<project>/.bottega/data.db`。
- 打开时设置 `PRAGMA journal_mode = WAL`、`PRAGMA foreign_keys = ON` 和 `PRAGMA busy_timeout = 0`。遇到 `SQLITE_BUSY` 时，应用异步重试，最多等待 5 秒。
- 服务端对每个项目持有一个写连接和一个只读连接。查询只使用只读连接。
- 这两个连接在该项目专用的子进程中。主进程不执行 SQL，也不读写迁移文件；它保留服务接口、项目锁和变更通知。
- 每次操作有时间限制，由主线程计时：查询、写入、列出表为 10 秒；迁移、建表、首次打开数据库和 `vacuumSnapshot` 为 60 秒。超时返回 `db_error`，该操作不保存任何更改，下一次调用使用新的连接。
- `ProjectDb.vacuumSnapshot` 在项目锁内使用参数化 `VACUUM INTO ?` 生成紧凑单文件快照（目标路径须为不存在的绝对路径）。项目已有活跃子进程时直接复用其只读连接；未打开子进程时以独立只读子进程执行 `VACUUM INTO` 并优雅退出，不在空白项目上建库，也绝不强杀活跃子进程后直接拷贝 `data.db`。
- Node 不能中断正在执行的单条 SQLite 语句。超时时，主进程终止子进程，等它退出并释放写锁后返回。子进程在提交前向主进程请求许可。已获许可的提交会先等待结果。
- 项目没有变更通知的订阅者，且连续 5 分钟没有进行中或等待中的调用时，主进程在项目锁内关闭它的子进程；下一次调用重新打开。项目有订阅者时子进程保持打开，因为新的子进程会让删除确认使用的表版本失效；最后一个订阅者离开后重新开始计时。

### 4.2 保留的表

以 `_bottega_` 开头的表由平台管理。任何 SDK 调用和 MCP 工具都不能直接写入它们。

```sql
CREATE TABLE _bottega_tables (
  name              TEXT PRIMARY KEY,   -- table name in this database
  description       TEXT NOT NULL,      -- one sentence: what the table is for
  group_label       TEXT,               -- e.g. '记账'
  table_id          TEXT,               -- stable UUID across renames, trash/restore, and in-place rebuilds
  created_by_thread TEXT,               -- thread id, or NULL
  created_by_app    TEXT,               -- app id, or NULL
  created_at        TEXT NOT NULL       -- UTC ISO 8601
) WITHOUT ROWID;

CREATE TABLE _bottega_migrations (
  id         INTEGER PRIMARY KEY,       -- NNNN from the file name
  name       TEXT NOT NULL,             -- <slug> from the file name
  sha256     TEXT NOT NULL,             -- hash of the file content
  source     TEXT NOT NULL,             -- 'agent' | 'app:<appId>' | 'user'
  applied_at TEXT NOT NULL
);

CREATE TABLE _bottega_table_identity (
  table_id    TEXT PRIMARY KEY,         -- matches _bottega_tables.table_id
  table_epoch INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE _bottega_row_revisions (
  table_id TEXT NOT NULL,
  key_json TEXT NOT NULL,               -- canonical typed PK JSON array via json_array(typeof, value/hex)
  revision INTEGER NOT NULL,
  PRIMARY KEY (table_id, key_json)
) WITHOUT ROWID;

CREATE TABLE _bottega_attachment_ops (
  operation_id TEXT PRIMARY KEY,
  table_id     TEXT NOT NULL,
  column_name  TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  result_json  TEXT,                    -- cleared to NULL after 7 days; tombstone row is kept permanently
  applied_at   TEXT NOT NULL
) WITHOUT ROWID;

CREATE INDEX idx_bottega_attachment_ops_compact
  ON _bottega_attachment_ops (applied_at)
  WHERE result_json IS NOT NULL;
```

服务端在打开写连接以及每次 `schema_version` 变化后，仅为每张有主键的普通用户表在 `temp.sqlite_schema` 维护一对临时触发器（`_bottega_rev_<safeTableId>_ins` 与 `_bottega_rev_<safeTableId>_upd`，零污染 `main.sqlite_schema`），在行插入或主键变更时递增 `_bottega_row_revisions.revision`。授权回调仅放行这些临时触发器读写 `_bottega_row_revisions`（且不计入变更通知表名），并拒绝外部直接读取 `_bottega_row_revisions` 与 `_bottega_attachment_ops`；`_bottega_migrations` 与 `_bottega_tables` 保持只读可查。

以 `_base_` 开头的表属于 Base。`_base_fields` 或 `_base_views` 不存在时，任何来源（Base、agent、用户）的迁移都可以创建它，迁移名不限。新表必须与第 10.1 节的定义一致（为兼容旧迁移和外部 Skill，创建 `_base_fields` 时同时接受不含 `label` 列的 6 列旧形态，服务端会在同一事务及打开旧库时自动补齐 `label TEXT` 列），服务端比较这些内容：表名（区分大小写）、每一列的名称、声明类型、非空、默认值和主键位置，`WITHOUT ROWID` 与 `STRICT`，约束产生的索引，以及外键。`CHECK` 和 `COLLATE` 不在比较范围内。有任何不同时迁移失败。服务端还拒绝创建其他 `_base_` 表、把表改名为 `_base_` 开头，以及对这两张表做 `ALTER`、`DROP`、建索引和建触发器。这些情况的错误码是 `migration_failed`，信息是 `Base manages that table.`。见第 10 节。

### 4.3 SQL 的限制

| 操作 | 允许的语句                               | 其他限制                                  |
| ---- | ---------------------------------------- | ----------------------------------------- |
| 查询 | 一条 `SELECT` 或 `WITH ... SELECT`       | 在只读连接上执行                          |
| 写入 | 一条 `INSERT`、`UPDATE`、`DELETE`        | 目标不能是 `_bottega_` 开头的表           |
| 迁移 | 一条或多条 DDL，以及随迁移执行的数据语句 | 不能创建、修改、删除 `_bottega_` 开头的表 |

判断方式（已在 Node 26.13 和桌面端 Electron 自带的 Node 24.22 上验证，记录见 plan.md 的 M1）：

- **只读。** 查询在只读连接上执行，写入由 SQLite 拒绝。`node:sqlite` 没有暴露 `sqlite3_stmt_readonly`，不使用它。
- **语句类型和目标表。** 用授权回调（`DatabaseSync.setAuthorizer`）判断。它在语句编译时报告每一个动作和表名，包括触发器间接写入的表。写入接口只放行 `INSERT`、`UPDATE`、`DELETE`，并拒绝目标是 `_bottega_` 开头的表。迁移拒绝创建、修改、删除 `_bottega_` 开头的表。
- **语句数量。** `node:sqlite` 的 `prepare` 收到多条语句时不报错，只执行第一条。所以查询和写入接口在编译前先用一个分隔器检查：第一条语句之后只能有空白、注释和一个可选的分号，否则返回错误 `multiple_statements`。分隔器只识别字符串、标识符引号和注释之外的分号。
- 不通过匹配关键字判断语句的类型。

参数必须通过占位符 `?` 传递。

一次 `query`、`exec`、`createTable` 或 `migrate` 请求的 SQL 文本和字符串参数合计不能超过 40 MiB（按 UTF-16 码元计）。超过时服务端返回 `invalid_request`，不打开事务，不备份，也不写迁移文件。WebSocket 传输收到超过 100 MiB 的消息时直接断开连接，不返回错误；SQLite 自身的上限是 1,000,000,000 字节。

### 4.4 迁移

文件名：`NNNN_<slug>.sql`。`NNNN` 是四位数字，从 `0001` 开始，连续递增。`slug` 的格式：`^[a-z0-9_]{1,40}$`。

应用一个迁移的步骤，必须按此顺序：

1. 获取该项目的迁移锁，使用 `BEGIN IMMEDIATE` 取得 SQLite 写锁。持锁校验迁移文件和账本，再确认本次迁移的编号。写锁持续到迁移提交或回滚。
2. 通过独立的只读连接和 SQLite 备份接口，把已提交的数据复制到备份目录的临时文件。复制完成后，原子改名为 `backups/data-<时间戳>.db`。下次备份会清理上次中断留下的临时文件。
3. 把迁移内容写入 `migrations/NNNN_<slug>.sql`。
4. 在一个事务里执行迁移内容，并插入 `_bottega_migrations` 的一行。
5. 更新 `_bottega_tables`。服务端按语句追踪表的创建、删除和重命名。新建或同名重建的表使用新用途。重命名时，用途和 `table_id` 随原表移动；同名原地重建或主键结构变化时保留 `table_id` 并递增 `_bottega_table_identity.table_epoch`，使旧 `recordRevision` 失效。
6. 在同一事务里更新 Base 的字段、视图引用和 `_bottega_table_moves` 中的表改名及删除记录，再提交事务。被删除的列在受影响的视图中显示提示。
7. 更新 Base 表索引并将备份修剪为最新 10 份，并广播 `schemaChanged` 为真的变更通知。

失败时回滚事务，删除本次生成的迁移文件和本次的备份，并返回错误：数据库没有变，这份备份是重复的。提交已经发出但结果不确定时，保留备份。只有提交成功的迁移才修剪旧备份，所以连续失败不会挤掉最后一份有用的备份。下次打开数据库时，在写锁内用临时硬链接和迁移账本处理子进程中断留下的文件。

首次打开数据库和分配新迁移编号前，服务端先校验已应用文件的名称和 `sha256`，再按编号应用待处理文件。检测到已应用文件缺失、被修改或编号重复时，返回 `migration_modified`。

服务端写入的迁移文件以 `-- bottega: <JSON>` 开头，记录 `source`、新增表的 `tables` 说明和可选的 `threadId`。没有这行的手工 SQL 文件以 `user` 为来源。手工迁移如果新增表，也需要在这行提供用途说明。拒绝未记录用途说明的新表时返回 `invalid_request`。

### 4.5 变更通知

每次写入或迁移提交后，服务端广播：

```ts
type ProjectDbChanged = {
  projectId: string;
  tables: string[]; // 受影响的表名
  schemaChanged: boolean;
  source: "agent" | "app" | "user";
  at: string; // UTC ISO 8601
};
```

受影响的表通过授权回调收集：语句编译时，回调报告它写入的每一张表，包括触发器间接写入的表。不通过解析 SQL。`node:sqlite` 没有更新钩子（update hook），不使用它。

服务端先按项目和订阅表过滤通知。客户端暂时跟不上时，同一来源的待发送通知合并受影响的表和结构变更标记。外部工具（例如 `sqlite3`）直接修改文件时，客户端在下一次查询时看到新数据。

### 4.6 独立 App 数据集（`appData`）与通用数据原语

可安装 App 可以使用不依附于任何项目的独立 SQLite 数据容器，由 `AppDataService` 托管：

- **物理隔离与永久墓碑**：每个数据集拥有稳定 `dataId`，目录为 `<stateDir>/app-data/<dataId>/`（结构与 `<project>/.bottega/` 相同，含 `data.db`、`migrations/`、`backups/`、`files/`）。主机状态库通过迁移 `015_AppData.ts`（与 `017_AppDataSchemaFloor.ts`）维护 `bottega_app_data`（`status IN ('active', 'deleted')`）与 `bottega_app_data_grants`。整库删除（`appData.delete`）会关闭子进程、原子撤销所有项目只读授权、删除目录并永久保留 `deleted` 墓碑，防止原 `dataId` 被重建或劫持；Space 中删除整个数据集调用 `appData.delete`，与普通 Base 表的单表回收站（`trashTable`）分离。
- **保留元数据表**：数据库额外维护 `_bottega_db_meta`（`data_version`、`time_zone`）、`_bottega_table_visibility`（数据库持久化 `hidden` 标记，卸载 App 后仍生效）与 `_bottega_retention_policies`（通用保留策略）。这三张表对外部查询不可读（`reserved_table`），且 `hidden = 1` 的辅助表不出现在 Base 索引与 Space 视图中。
- **五项通用数据原语**（`projectDb.*` 与 `appData.*` 共用，不含任何站点专属逻辑）：
  1. `db.transaction(steps, options?)`：在单个 `BEGIN IMMEDIATE ... COMMIT` 中顺序执行最多 64 步语句，支持 `readOnly` 与 `onZeroChanges: "continue" | "stop" | "rollback"`，并与 `DEFERRABLE INITIALLY DEFERRED` 外键兼容。
  2. 单调 `dataVersion`：每次已提交写入（含 `exec`、`transaction`、`updateRow`、`updateAttachments`、`migrate`、`trashTable`、`restoreTable`、`setTableVisibility`、`applyRetentionPolicy` 及宿主自动清理）原子递增 `_bottega_db_meta.data_version`。
  3. 原子保留策略（`db.previewRetentionPolicy` / `db.applyRetentionPolicy`）：基于 DST 安全的 IANA 时区日历天边界与行数上限计算并清理；应用时校验 `expectedDataVersion` 与 `expectedDayKey`，不匹配返回 `status: "conflict"` 或 `"day_changed"` 而不删数据；支持通过 `cutoffSync` 同步状态表阈值并在清理墓碑前推进水印；宿主在每次读取前及每 15 分钟自动执行到期清理，即使 App 暂停或卸载也保持生效。
  4. 表可见性与元数据（`db.setTableVisibility` / `db.getMetadata`）：查询当前 `dataVersion`、`timeZone`、`hiddenTables`、`retentionPolicy`、`sizeBytes` 和 `quotaBytes`。
  5. 单库配额与表级只读白名单：超过 `quotaBytes`（`appData` 默认 256 MiB）的非删除写入拒绝返回 `quota_exceeded`，绝不静默删旧数据；跨项目只读查询支持服务端 `SQLITE_READ` `allowedTables` 白名单。
- **宿主绑定数据库目标（`AppDbTarget`）** 由宿主选择项目 Base（`project`）、独立数据集（`appData`）或已授权项目关联（`installedProject`）。页面不能指定其他项目或数据集。独立数据集收到 `deleted: true` 或 `data_deleted` 后失效。项目型安装包只开放[受限记录接口](#项目-app-数据通道)，解绑或换版后旧页面需重新打开。

## 5. SDK

项目安装包使用 `db.records` 接受逻辑表、操作和结构化参数。项目文件沿用第 2 节的边界。主机提供了[项目文件 RPC](#项目-app-文件)，页面 SDK 已接入 `workspace.list/readText/writeText/readBlob/createBlob`。宿主逐次验证项目、快照、启用标记、当前许可及写入上限。已授予的查看权限不允许持久化。接口尚未接入时拒绝操作，不回落到任意 SQL 或附件接口。

SDK 是注入到每个 App 页面的脚本。它提供 `window.bottega`。

```ts
interface Bottega {
  readonly version: "1";
  init(): Promise<Bottega["context"]>;
  readonly context: {
    appId: string;
    projectId: string;
    locale: string; // e.g. "zh-CN"
    theme: "light" | "dark";
    surface: "page" | "panel" | "window" | "widget"; // 第 6.6 节
    route: string; // 第 6.7 节。没有指定时是 ""
    canWrite: boolean; // 当前数据库可写。文件权限另查 workspace。
    workspace?: Pick<ProjectFileAccess, "read" | "write" | "writeLimits" | "reason">;
    browser: {
      view: "unsupported" | "prompt" | "denied" | "granted";
      observe: "unsupported" | "prompt" | "denied" | "granted";
      decorate: "unsupported" | "prompt" | "denied" | "granted"; // 第 1 期固定返回 "unsupported"
    };
  };

  db: {
    query<Row = Record<string, unknown>>(
      sql: string,
      params?: SqlValue[],
      page?: {
        limit?: number;
        offset?: number;
        withTableVersion?: string;
        withRecordIdentity?: string;
      },
    ): Promise<{
      rows: Row[];
      hasMore: boolean;
      tableVersion?: string;
      recordIdentity?: { tableId: string; tableEpoch: number; rowRevisions: string[] };
    }>;

    exec(
      sql: string,
      params?: SqlValue[],
      options?: { guard?: WriteGuard; expectedChanges?: number },
    ): Promise<{
      changes: number;
      lastInsertRowid: number | string;
      rejected?: "table_changed" | "missing_primary_key";
    }>;

    transaction(
      steps: Array<{
        sql: string;
        params?: SqlValue[];
        readOnly?: boolean;
        onZeroChanges?: "continue" | "stop" | "rollback";
      }>,
      options?: { readOnly?: boolean },
    ): Promise<{
      results: Array<{
        rows: Array<Record<string, SqlValue>>;
        changes: number;
        lastInsertRowid?: number | string;
      }>;
      stoppedAt: number | null;
      dataVersion: number;
    }>;

    setTableVisibility(
      table: string,
      hidden: boolean,
    ): Promise<{ table: string; hidden: boolean; dataVersion: number }>;
    setTableVisibility(input: {
      table: string;
      hidden: boolean;
    }): Promise<{ table: string; hidden: boolean; dataVersion: number }>;

    getMetadata(): Promise<{
      dataVersion: number;
      timeZone: string;
      hiddenTables: string[];
      retentionPolicy: ProjectDbRetentionPolicy | null;
      sizeBytes: number;
      quotaBytes: number | null;
    }>;

    previewRetentionPolicy(
      input: ProjectDbRetentionPolicy | { policy: ProjectDbRetentionPolicy },
    ): Promise<{
      rowsToDelete: number;
      eventRowsToDelete: number;
      dataVersion: number;
      dayKey: string;
      cutoffUtc: string | null;
    }>;

    applyRetentionPolicy(input: {
      expectedDataVersion: number;
      expectedDayKey: string;
      policy: ProjectDbRetentionPolicy;
    }): Promise<{
      status: "applied" | "conflict" | "day_changed";
      rowsDeleted: number;
      eventRowsDeleted: number;
      dataVersion: number;
      dayKey: string;
      cutoffUtc: string | null;
    }>;

    updateRow(input: {
      table: string;
      tableId: string;
      key: Array<{
        column: string;
        storage: "integer" | "real" | "text" | "blob";
        value: SqlValue;
      }>;
      recordRevision: string;
      columns: Array<{
        column: string;
        expected: { storage: "null" | "integer" | "real" | "text" | "blob"; value: SqlValue };
        next: { storage?: "null" | "integer" | "real" | "text" | "blob"; value: SqlValue };
        kind?: "attachment" | "non_attachment";
      }>;
    }): Promise<{
      status:
        | "updated"
        | "conflict"
        | "row_not_found"
        | "row_identity_changed"
        | "field_type_changed"
        | "trigger_conflict";
      record?: BaseRecordRef;
      committed?: {
        key: BaseRecordRef["key"];
        recordRevision: string;
        cells: Record<
          string,
          { storage: "null" | "integer" | "real" | "text" | "blob"; value: SqlValue }
        >;
      };
    }>;

    migrate(input: { name: string; sql: string; tables?: TableInfo[] }): Promise<{ id: number }>;

    // Base only. Lists Apps affected by a proposed rename or deletion.
    migrationWarnings(input: { table: string; column?: string }): Promise<string[]>;
    tables(): Promise<
      Array<
        TableInfo & { tableId?: string; columns: ColumnInfo[]; rowCount: number; strict?: boolean }
      >
    >;

    subscribe(
      tables: string[],
      listener: (change: { tables: string[]; schemaChanged: boolean }) => void,
    ): () => void;
  };

  ai: {
    // Calls one function declared in app.json "ai.functions". No tools. Returns the validated output.
    call<Result = unknown>(
      name: string,
      input?: Record<string, unknown>,
    ): Promise<{ result: Result }>;
  };

  agent: {
    // Opens a thread for work that needs tools. The user watches and approves in that thread.
    run(input: { prompt: string; title?: string }): Promise<{ threadId: string }>;
  };

  browser: {
    open(): Promise<AppBrowserState>;
    observe(listener: (event: AppBrowserObserveEvent) => void): () => void;
    onStateChange(listener: (state: AppBrowserState) => void): () => void;
    readThumbnail(ref: string): Promise<string | null>;
    openDetail(path: string): Promise<void>;
    closeDetail(): Promise<void>;
    close(): Promise<void>;
  };

  ui: {
    routeChanged(route: string): Promise<void>; // Base only
    downloadAttachment(input: { id: string; name?: string; mimeType?: string }): Promise<{
      status:
        | "started"
        | "dismissed"
        | "cancelled"
        | "unauthorized"
        | "not_found"
        | "unavailable"
        | "failed";
    }>;
    openProjectFile?(input: { path: string }): Promise<{
      status:
        | "opened"
        | "invalid_path"
        | "outside_workspace"
        | "not_found"
        | "not_a_file"
        | "unauthorized"
        | "unavailable"
        | "failed";
    }>; // Exposed when capabilities.openProjectFile is advertised by the host
    searchProjectFiles?(input?: { query: string; limit?: number }): Promise<{
      entries: Array<{ path: string; parentPath?: string }>;
      truncated: boolean;
    }>; // Base only; exposed when capabilities.searchProjectFiles is advertised
  };

  assets: {
    renew(): Promise<void>;
  };

  workspace: {
    canWrite(input: {
      operation: "writeText" | "createBlob";
      path: string;
      size?: number;
    }): boolean;
    list(input: {
      path: string;
      cursor?: string;
      limit?: number;
    }): Promise<
      WorkspaceFailure | { status: "ok"; entries: WorkspaceEntry[]; nextCursor: string | null }
    >;
    readText(input: { path: string }): Promise<
      | WorkspaceFailure
      | {
          status: "ok";
          text: string;
          eol: "lf" | "crlf" | "cr" | "mixed" | "none";
          revision: string;
          size: number;
          mtimeMs: number;
        }
    >;
    writeText(input: {
      path: string;
      text: string;
      expectedRevision: string;
    }): Promise<
      WorkspaceFailure | { status: "ok"; revision: string; size: number; mtimeMs: number }
    >;
    readBlob(input: {
      path: string;
    }): Promise<WorkspaceFailure | { status: "ok"; blob: Blob; size: number }>;
    createBlob(input: {
      path: string;
      blob: Blob;
    }): Promise<WorkspaceFailure | { status: "ok"; path: string; size: number }>;
  };

  files: {
    put(
      file: Blob,
      name: string,
    ): Promise<{ id: string; url: string; type?: string; size?: number }>;
    url(id: string): string;
    readonly accessExpiresAt?: number;
  };

  on(event: "themechange", listener: (theme: "light" | "dark") => void): () => void;
  on(event: "navigate", listener: (route: string) => void): () => void; // 第 6.7 节
  on(event: "localechange", listener: (locale: string) => void): () => void;
  on(event: "permissionschange", listener: (canWrite: boolean) => void): () => void;
  on(
    event: "workspacepermissionschange",
    listener: (access: Bottega["context"]["workspace"]) => void,
  ): () => void;
  on(event: "fileaccesschange", listener: () => void): () => void;
  on(
    event: "agentdone",
    listener: (done: { threadId: string; status: "completed" | "failed" | "cancelled" }) => void,
  ): () => void;
}

type SqlValue = string | number | null | boolean;
type WriteGuard =
  | { kind: "delete"; table: string; version: string }
  | { kind: "insert" | "insertBatch"; table: string };
type TableInfo = { name: string; description: string; groupLabel?: string };
type ColumnInfo = {
  name: string;
  type: string;
  notNull: boolean;
  primaryKey: boolean;
  rowIdAlias?: boolean; // The key aliases SQLite's generated rowid.
  hasDefault?: boolean; // Whether SQLite defines a primary-key default.
  generated?: boolean; // A virtual or stored generated column.
};
type JsonSchema = Record<string, unknown>;
```

规则：

- `db.query` 的 `limit` 默认 100，最大 500。`offset` 默认 0。服务端多取一行来计算 `hasMore`。
- 查询结果和 `lastInsertRowid` 将超出 JavaScript 安全整数范围的整数转为十进制字符串。查询结果中的 BLOB 转为 Base64 字符串。绑定的布尔参数按 SQLite 约定写入为 0 或 1。
- Base 使用 `expectedChanges` 校验批量写入的行数。行数不同则事务回滚。删除确认使用 `db.query` 返回的表版本。宿主在写入事务内检查版本。单行插入可要求宿主在触发器执行后回查主键。检查失败时，宿主回滚并通过 `rejected` 返回原因。
- `db.subscribe` 的 `tables` 为空数组时，订阅整个数据库。
- `ai.call` 和 `agent.run` 是两种不同的能力，见第 11 节。
- SDK 自动收集运行时的错误并交给宿主，见第 6.5 节。App 不需要调用任何接口。
- `db.migrate` 的 `tables` 给出迁移新建的每张表的用途说明。迁移新建了表但没有给出说明时，返回 `invalid_request`。
- `ai.call` 的超时是 120 秒。`agent.run` 立即返回对话的 ID，不等待结果；这一轮结束时 App 收到 `agentdone` 事件。
- `files.put` 的单个文件上限是 25 MB。
- SDK 的所有方法在失败时抛出 `BottegaError`。

```ts
interface BottegaError extends Error {
  code: ErrorCode;
  details?: unknown;
}

type ErrorCode =
  | "invalid_request" // 参数不合法
  | "sql_not_allowed" // 语句类型不符合 4.3
  | "multiple_statements" // 一次调用里有多于一条语句
  | "reserved_table" // 写入保留的表，或读取受保护的内部表
  | "conflict" // 并发冲突、幂等指纹不符或触发器改动目标记录
  | "row_not_found" // 目标行不存在
  | "row_identity_uncertain" // 记录身份已变化，无法安全写回
  | "field_type_changed" // 字段在 _base_fields 中的类型已改变
  | "db_error" // SQLite 返回的错误。message 是 SQLite 的原始信息
  | "migration_failed"
  | "migration_modified"
  | "agent_unavailable" // 没有可用的 agent
  | "agent_timeout"
  | "schema_mismatch" // agent 的结果不符合 schema
  | "too_large"
  | "quota_exceeded" // 单库体积超过配额，拒绝非删除写入
  | "day_changed" // 应用保留策略时所在 IANA 时区的日历天已切换
  | "data_deleted" // 独立 App 数据集已被永久删除
  | "host_unavailable" // 与主机的连接断开
  | "method_not_found"
  | "UNSUPPORTED"
  | "NOT_GRANTED"
  | "OUT_OF_SCOPE"
  | "READ_ONLY"
  | "OFFLINE"
  | "CONFLICT"
  | "DAY_CHANGED"
  | "SESSION_ENDED";
```

## 6. 桥协议

宿主从当前文档绑定调用身份。自建项目 App、项目型安装、独立数据集和宿主管理使用各自的入口。安装版的项目、安装、关联和启用标记均取自主机，不能由页面拼装。换版、解除或会话失效时停用旧桥和监听，丢弃过期回执。

App 页面与宿主之间使用 `window.postMessage`。所有消息是可结构化克隆的对象。

### 6.1 信封

```ts
type BridgeMessage =
  | { bottega: 1; type: "request"; id: number; method: string; params: unknown }
  | { bottega: 1; type: "response"; id: number; result: unknown }
  | {
      bottega: 1;
      type: "response";
      id: number;
      error: { code: ErrorCode; message: string; details?: unknown };
    }
  | { bottega: 1; type: "event"; event: string; payload: unknown };
```

### 6.2 方法

| 方法                        | 方向        | 参数                                                                     | 结果                                                                                                                              |
| --------------------------- | ----------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `init`                      | App → 宿主  | `{ sdk: "1", assetMount? }`                                              | `Bottega["context"]`、签名地址与过期时间 `expiresAt`                                                                              |
| `db.query`                  | App → 宿主  | `{ sql, params, limit, offset, withTableVersion?, withRecordIdentity? }` | `{ rows, hasMore, tableVersion?, recordIdentity? }`                                                                               |
| `db.exec`                   | App → 宿主  | `{ sql, params, guard? }`                                                | `{ changes, lastInsertRowid, rejected? }`                                                                                         |
| `db.transaction`            | App → 宿主  | `{ steps, readOnly? }`                                                   | `{ results, stoppedAt, dataVersion }`                                                                                             |
| `db.updateRow`              | App → 宿主  | `{ table, tableId, key, recordRevision, columns }`                       | `{ status, record?, committed? }`                                                                                                 |
| `db.migrate`                | App → 宿主  | `{ name, sql, tables }`                                                  | `{ id }`                                                                                                                          |
| `db.tables`                 | App → 宿主  | `{}`                                                                     | 表的数组（含 `tableId`、`hidden?`）                                                                                               |
| `db.setTableVisibility`     | App → 宿主  | `{ table, hidden }`                                                      | `{ table, hidden, dataVersion }`                                                                                                  |
| `db.getMetadata`            | App → 宿主  | `{}`                                                                     | `{ dataVersion, timeZone, hiddenTables, retentionPolicy, sizeBytes, quotaBytes }`                                                 |
| `db.previewRetentionPolicy` | App → 宿主  | `{ policy }`                                                             | `{ rowsToDelete, eventRowsToDelete, dataVersion, dayKey, cutoffUtc }`                                                             |
| `db.applyRetentionPolicy`   | App → 宿主  | `{ expectedDataVersion, expectedDayKey, policy }`                        | `{ status, rowsDeleted, eventRowsDeleted, dataVersion, dayKey, cutoffUtc }`                                                       |
| `db.subscribe`              | App → 宿主  | `{ subscriptionId, tables }`                                             | `{}`                                                                                                                              |
| `db.unsubscribe`            | App → 宿主  | `{ subscriptionId }`                                                     | `{}`                                                                                                                              |
| `ai.call`                   | App → 宿主  | `{ name, input, configuration }`                                         | `{ result } 或 { status }`                                                                                                        |
| `agent.run`                 | App → 宿主  | `{ prompt, title }`                                                      | `{ threadId }`                                                                                                                    |
| `app.error`                 | App → 宿主  | `AppErrorReport`（第 6.5 节）                                            | `{}`                                                                                                                              |
| `files.put`                 | App → 宿主  | `{ name, bytes }`                                                        | `{ id, url, type?, size? }`                                                                                                       |
| `ui.resize`                 | App → 宿主  | `{ height }`                                                             | `{}`                                                                                                                              |
| `ui.downloadAttachment`     | App → 宿主  | `{ id, name?, mimeType? }`                                               | `{ status }`（只读放行，不受 125 秒 RPC 超时限制）                                                                                |
| `ui.openProjectFile`        | App → 宿主  | `{ path }`                                                               | `{ status }`（需宿主通告能力及 `filesystem:read`；严格基于项目 `workspaceRoot` 校验边界，权限变化通过 `capabilitieschange` 同步） |
| `ui.searchProjectFiles`     | Base → 宿主 | `{ query, limit? }`                                                      | `{ entries, truncated }`（仅 Base，需 `filesystem:read`，仅检索项目 `workspaceRoot` 内的普通文件）                                |

| 事件          | 方向       | 负载                                        |
| ------------- | ---------- | ------------------------------------------- |
| `db.changed`  | 宿主 → App | `{ subscriptionId, tables, schemaChanged }` |
| `themechange` | 宿主 → App | `{ theme }`                                 |
| `agentdone`   | 宿主 → App | `{ threadId, status }`                      |
| `navigate`    | 宿主 → App | `{ route }`                                 |
| `app.access`  | 宿主 → SDK | `{ entryUrl, fileUrlPrefix, expiresAt }`    |

### 6.3 宿主的校验

宿主必须：

- 浏览器在 `init` 时校验 `event.source` 和该 iframe 的随机标识，然后为当前文档绑定专用消息通道。随机标识位于入口地址的查询参数，页内路由可以使用 URL 片段。文档刷新后重新校验并关闭旧通道和订阅。沙箱 iframe 的 origin 是 `null`，多个 iframe 可有相同的序列化 origin。
- 把 `appId` 和 `projectId` 绑定在 iframe 上，由宿主填入。忽略消息里出现的这两个字段。
- 对未知的方法返回 `method_not_found`。

### 6.4 手机端

手机端在 WebView 的沙箱 iframe 中运行 App。SDK 根据入口的 `transport=webview` 选择通道。外层文档验证 iframe 来源与会话标识，接收专用 MessagePort，再通过 `window.ReactNativeWebView.postMessage` 转发消息。原生宿主验证只有外层文档持有的随机标识，使用注入脚本沿原通道回复。信封与 Web 相同，附件在原生通道上用 Base64 传输。

WebView 拦截 App 入口以外的导航，并启用内联与全屏媒体播放（`allowsInlineMediaPlayback`、`allowsFullscreenVideo`），内部沙箱 iframe 启用 `allow="fullscreen"`。离开当前文档时关闭桥和订阅，重试创建新文档。App 的权限和签名资源续期沿用 Web 规则。手机端使用 `context.surface = "page"`。窄屏 Base 先显示表列表，选表后进入视图。

Base 的 iframe 启用 `allow-downloads`。原生 Base 通过 `ui.shareCsv(name, text)` 把生成的 CSV 交给系统分享面板。上限为 25 MiB。桥只接受内置 Base 的导出请求，CSV 保存在设备的临时文件目录。项目附件统一通过 `ui.downloadAttachment({ id, name?, mimeType? })` 下载：宿主自行拼出带 `?download=1` 的已签名地址，Web/桌面端由父窗口拉取并触发下载，手机端先落缓存盘再调系统分享面板（未分享或失败时立即删除临时目录；已分享文件为接收方保留缓存，并在后续下载时清理超过 24 小时的过期目录）；仅收到 HTTP 401 时续期重试一次。

### 6.5 运行时错误的收集

目的：App 在使用中出错时，agent 能拿到可以复现的现场。用户不需要描述问题。

SDK 在加载时安装收集器，并把每条错误用 `app.error` 交给宿主：

```ts
type AppErrorReport = {
  kind: "exception" | "rejection" | "console" | "sdk";
  message: string; // 最多 2000 个字符
  stack?: string; // 最多 4000 个字符
  // kind 为 "sdk" 时：失败的 SDK 调用
  call?: { method: string; sql?: string; code: ErrorCode };
  at: string; // UTC ISO 8601
};
```

| 来源                                           | `kind`      |
| ---------------------------------------------- | ----------- |
| `window` 的 `error` 事件及捕获到的脚本加载失败 | `exception` |
| `unhandledrejection` 事件                      | `rejection` |
| `console.error`                                | `console`   |
| 任何以错误结束的 SDK 调用                      | `sdk`       |

宿主在内存里为每个 App 文档保留最近 20 次 SDK 调用的摘要：方法、SQL、是否成功、耗时。成功的调用不产生额外的 RPC。文档刷新后，摘要重新开始。

宿主把每条报告连同这份摘要（从新到旧）转交服务端（`apps.reportError`）。宿主先把失败的调用记入摘要，SDK 随后才报告这次失败，所以摘要包含失败的调用。服务端为每个 App 在内存里保留：

- 最近 50 条错误。5 秒内内容相同的错误只记一条。每个 App 每分钟最多接收 20 条，超出的丢弃。
- 最新一条被接收的报告所附带的调用摘要，即导致这次错误的调用。被去重或限流丢弃的报告不改变它。

这些记录不写入磁盘。App 通过检查并重新发布后清空。"忽略"清空错误和调用摘要。

界面：一个 App 有未处理的错误时，App 区域的上方显示一条提示，带两个操作："让 AI 修复"和"忽略"。"让 AI 修复"打开该 App 的编辑对话，并预先填入一句说明。Agent 用 `bottega_app_errors`（第 9.2 节）读取详细内容。

### 6.6 App 的打开方式

一个 App 有三种打开方式。三种方式使用同一个显示组件（`AppFrame`）、同一个桥、同一个版本。

| 方式     | `context.surface` | 入口                                                                           | 外观                               |
| -------- | ----------------- | ------------------------------------------------------------------------------ | ---------------------------------- |
| 整页     | `page`            | Sidebar 的"Apps"入口打开 App 列表，点击一个 App。固定的 App 直接显示在 sidebar | 占据主区域。Sidebar 保留           |
| 第三栏   | `panel`           | 对话右侧面板的列表里的"App"和"Base"。也可以从整页的菜单选择"在对话旁边打开"    | 右侧面板里的一个标签页，与对话并排 |
| 独立窗口 | `window`          | 整页和第三栏的菜单里的"在新窗口打开"                                           | 只有 App，没有 sidebar，没有对话   |

规则：

- 同一个 App 可以同时以多种方式打开。每一处有自己的 iframe 和桥。它们通过 `db.subscribe` 保持一致。
- 切换标签或收起第三栏后，已打开的 App 保留当前页面。关闭 App 标签会释放该页面。
- App 可以读取 `context.surface` 来调整布局。第三栏的宽度可以小到 320 像素，App 必须在这个宽度下可用。
- 路由：整页是 `/apps/<projectId>/<appId>`，App 列表是 `/apps`，独立窗口是 `/app-window/<projectId>/<appId>`。远程 App 窗口用 `environmentId` 指向已配对的环境，从该环境加载页面和数据库。
- 独立窗口：桌面端打开一个新的应用窗口；Web 端用 `window.open` 打开这个路由。手机端没有这种方式。
- 桌面端的远程窗口只使用自己的配对记录。SSH 窗口沿用该环境已有的会话凭证。
- 桌面连接目录读取接口返回加密文件解密后的 JSON、表示目录不存在的 `null`，或表示钥匙串暂时不可用的 `false`。客户端遇到 `false` 时可打开本地环境，下次读写仍须重新读取原目录。
- 第三栏的列表列出当前对话所在项目的 App 和内置 App。不属于项目的对话列出"个人"数据库的内置 App。
- Agent 新建表后，对话显示以表名命名的按钮。使用「用 Base 记录」复用已有表时，回复也会提供按钮，打开本轮操作的表或视图。如果没有可识别的目标，按钮会打开本项目的 Base。桌面端复用第三栏的 Base 标签，手机端从对话进入 Base，返回即回到原对话。
- 第三栏里的 App 是右侧面板的一种标签（`kind: "app"`），可以同时打开多个，也可以与浏览器、文件等其他标签并存。
- 切换第三栏标签时保留已打开的 App 文档。页面、附件和桥的 RPC 使用同一个环境。
- 首次发布时 App 固定在 sidebar。固定状态随项目保存。侧栏显示已连接且有读取权限的主机上的固定 App，入口保留原来的主机。没有固定的 App 仍然在 App 列表里。

### 6.7 打开 App 里的指定页面

宿主可以告诉 App 打开哪个页面。例子：对话里的表卡片要定位到一张表。

- `route` 是一个字符串，最多 500 个字符。它的格式由 App 自己定义。宿主不解释它。
- 打开 App 时，宿主把 `route` 放进 `init` 的结果。App 从 `bottega.context.route` 读取。
- App 已经打开时，宿主发送 `navigate` 事件。App 用 `bottega.on("navigate", listener)` 接收，并且不重新加载。
- 第三栏的 App 标签保存它最近一次的 `route`。
- 语言或写权限改变时，宿主更新 SDK 的上下文并发送 `localechange` 或 `permissionschange`。服务端始终执行实际的权限校验。
- Base 用 `table/<表名>` 打开表，可追加 `/view/<视图 id>` 选择视图，再追加 `/record/<记录键>` 直达记录。每段分别用 `encodeURIComponent` 编码。记录键是 JSON 数组，每个主键字段保存列名、SQLite 存储类型和值。

Base 通过 `ui.routeChanged` 报告当前表和视图。整页的 `route` 查询参数随之更新，侧栏链接可以再次导航到原来的表。菜单打开独立窗口时带上当前 `route`。

## 7. App 页面的安全

受限 App 按已认证的客户端判断。浏览器会话为 Web，本机桌面启动授权为桌面。Connect 在 `POST /oauth/token` 的交换或续期中声明 `client_surface`，通过已有校验后只补空值。此声明信任已授权客户端，不提供远程设备证明。未知类型不能打开受限 App。不支持的端不能获得项目数据、入口或挂载。HTTP 访问受限资源必须持有主机核准的当前挂载，嵌入策略仅允许实际批准的父来源。

| 项目             | 规则                                                                                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iframe           | `sandbox="allow-scripts allow-forms"`，`allow="fullscreen"`。不加 `allow-same-origin`                                                                    |
| 静态文件路由     | `GET /api/apps/<projectId>/<appId>/<path>`。要求 `orchestration:read`。沙箱用 `<appId>/~<签名凭证>/<path>`，App 的子资源用相对路径。只提供当前版本文件。 |
| SDK 与 UI 库路由 | `GET /api/app-runtime/<version>/sdk.js`、`/api/app-runtime/<version>/ui/*`、`/api/app-runtime/<version>/tokens.css`。仅包含通用构建产物。                |
| CSP              | 由静态文件路由的响应头给出。见下                                                                                                                         |
| 服务端           | 所有数据操作走已认证的 RPC。静态文件路由不接受任何写入                                                                                                   |

CSP 的内容：

```
default-src 'none';
script-src 'unsafe-inline' <主机 origin>/api/app-runtime/ <主机 origin>/api/apps/ https://esm.sh https://cdn.jsdelivr.net;
style-src 'unsafe-inline' <主机 origin>/api/app-runtime/ <主机 origin>/api/apps/;
img-src data: blob: <主机 origin>/api/;
media-src blob: <主机 origin>/api/;
font-src <主机 origin>/api/app-runtime/;
connect-src 'none';
base-uri 'none';
form-action 'none';
sandbox allow-scripts allow-forms;
```

`connect-src 'none'` 表示 App 不能自己发起网络请求。所有数据通过桥。

App 的 HTML 允许同源 Web 外壳、Bottega 的 Electron 外壳和签名凭证指定的 Web 源嵌入。`apps.get` 为有读取权限的会话签发有效期不超过一小时的凭证（按 30 分钟时间桶对齐，剩余有效时长为 30–60 分钟，以便同一窗口内重复打开复用相同的静态资源 URL 并命中浏览器私有缓存），范围限定为指定 App 的当前快照及同一项目的附件。宿主在到期前和上传附件时续签，通过桥更新 App 的页面和附件地址。续签保留当前页面和页内路由。凭证只用于读取静态资源。普通文件地址仍需要有读取权限的会话。

App 在按需加载代码前可调用 `assets.renew()`。SDK 在每次文档连接时传入该文档实际加载的静态资源目录，宿主为 SDK 运行时和当前快照的非入口文件续签。服务端确认原签名属于同一项目、App、快照和嵌入来源。入口 HTML 和附件使用各自有效的签名。所有 HTML 文档（包括入口 HTML 与次级 HTML）返回 `Cache-Control: no-store, no-transform` 以阻止远程中继代理向文档注入脚本；已签名的不可变非 HTML 快照资源、打包带版本号的签名运行时资源和内联展示的签名媒体附件（`image/*` / `audio/*` / `video/*`）不带 `no-transform`（允许经中继进行压缩传输），并返回有效期受凭证剩余时间限制的 `private, max-age=..., immutable` 与 `ETag`/`304`。非内联附件与 `?download=1` 仍返回 `no-store`。

例外：内置 App 的清单里有 `network` 时，这些 origin 加入 `connect-src` 和 `img-src`。Base 用它加载地图瓦片：`"network": ["https://tiles.openfreemap.org"]`。

Base 的 MapLibre 使用 Vite 打包的经典 worker。MapLibre 先读取 `blob:` 包装脚本，再用它在不透明来源的 iframe 内启动 worker。宿主只对内置 App 在 `worker-src` 和 `connect-src` 放行 `blob:`。地图保留来源署名，并在瓦片请求失败时保留位置标记和状态提示。原瓦片服务要求浏览器发送 Referer，因此改用 OpenFreeMap 并保留 `no-referrer`。见 [OpenStreetMap 瓦片使用规则](https://operations.osmfoundation.org/policies/tiles/)、[OpenFreeMap 使用条款](https://openfreemap.org/tos/)。

已知的限制：这套策略阻止 App 发起请求、加载外部图片、打开新窗口和提交表单。它不能阻止 App 把自己的页面导航到一个外部地址（`location.href`，或 `<meta http-equiv="refresh">`），并把数据放在这个地址里带出去。浏览器没有提供限制这种导航的 CSP 指令。实测确认了这一点。发生时，宿主在 12 秒后显示"无法打开这个 App"。桌面端和手机端的外壳可以拦截这种导航，Web 端不能。项目里的 App 由用户自己的 agent 编写，所以首版接受这个限制；App 可以分发之前必须重新评估（规划仓库的 decisions.md D-40）。

注入：静态文件路由在返回 `entry` 指向的 HTML 时，在 `<head>` 的最前面插入设计令牌的样式表和 SDK 脚本；普通 App 还会插入 UI 库的自动加载脚本，内置 Base 不使用 `@ui-sdk/web`，省略该脚本以减少冷启往返和 DOM 监听开销。

附件由 `GET` / `HEAD /api/app-files/<projectId>/<id>` 提供（支持单段 RFC 9110 `Range` 返回 `206` / `416`，`HEAD` 忽略 `Range` 返回完整头和空体；媒体类型按共享双向 MIME 表解析，覆盖 `.flac` 等格式；带 `?download=1&name=...` 时清洗文件名并按 UTF-8 截断至 ≤ 255 字节，返回 `application/octet-stream`、RFC 5987 `Content-Disposition` 与 `Access-Control-Expose-Headers: content-disposition`）。SDK 用 `/api/app-files/<projectId>/~<签名凭证>/<id>` 生成显示地址，并通过 `sdk.files.accessExpiresAt` 暴露真实过期时间。手动上传 `files.put`（上限 25 MiB，RPC 以 Base64 传输）与 Agent 项目文件入库（上限 50 MiB，单遍流式写临时文件并原子硬链接去重，展示名不影响落盘后缀）共用 `mediaSniff.ts` 前 32 字节魔数优先嗅探，并返回服务端核实后的 `type` 与 `size`。版本、未知路径和文件类型的校验在服务端执行。

App 静态文件和运行时文件需要读取权限。宿主在注入 SDK、样式和 UI 模块时，使用 App 入口的签名路径作为运行时请求的授权前缀。宿主续期时会延续当前文档已有的运行时前缀，使之后加载的 UI 组件仍有权限。续期只作用于同一项目、App、版本和嵌入来源。只有内置 Base 的沙箱允许从页面下载 CSV。

### 7.1 设计令牌

`tokens.css` 定义这些 CSS 变量。明暗模式通过 `:root[data-theme]` 切换。

| 变量                                                 | 用途                                    |
| ---------------------------------------------------- | --------------------------------------- |
| `--bg`、`--bg-subtle`、`--bg-elevated`、`--bg-muted` | 背景（`--bg-muted` 用于悬停和次要控件） |
| `--fg`、`--fg-muted`                                 | 文字                                    |
| `--border`                                           | 边框                                    |
| `--accent`、`--accent-fg`                            | 强调色及其上的文字                      |
| `--danger`、`--success`、`--warning`                 | 状态色                                  |
| `--radius-sm`、`--radius-md`、`--radius-lg`          | 圆角                                    |
| `--space-1` 到 `--space-8`                           | 间距                                    |
| `--font-sans`、`--font-mono`                         | 字体                                    |
| `--text-sm`、`--text-md`、`--text-lg`、`--text-xl`   | 字号                                    |

`--bg-selected`（侧栏选中行）、`--island-*`（通知浮层）和 `--sky-*`（引导页星空）也在 `tokens.css` 里，只供外壳使用，不属于 App 的令牌契约。

外壳的主题与 `tokens.css` 必须来自同一份令牌定义。

注入到 App 页面的 `sdk.js` 和 `tokens.css` 地址带 `?v=<文件内容的哈希>`，`ui/web.js` 带 `?v=<UI 库的版本>`。只有哈希与当前文件一致的 `sdk.js`、`tokens.css` 请求可以长期缓存；其余请求和 `ui/*` 每次向服务端重新验证。

### 7.2 UI 库

- 由宿主提供 `@ui-sdk/web` 包里的 `browser/` 目录。App 运行环境第 1 版使用 `0.1.0-beta.13`。
- App 用 `<ui-*>` 标签。组件在标签第一次出现时自动加载。
- 已生成的 App 绑定在 `/api/app-runtime/<version>/` 的版本号上。升级 UI 库时增加新的版本目录，保留旧的。

## 8. 服务端 RPC

安装生命周期按主机和包串行处理。项目型安装允许零个关联。宿主先选项目并准备关联，用户在原生界面确认后才能启用。每次确认校验当前会话和项目根身份。重绑产生新的关联标识，换版或恢复轮换启用标记。文件授权、模型设置与任务按来源和项目隔离。任务接口接入后，新任务的 `AppThreadOrigin.sourceKey` 由服务端生成，旧任务只归入原自建来源。

新增的方法加在 `<repo>/packages/contracts/src/rpc.ts` 的 `WS_METHODS`，处理函数加在 `<repo>/apps/server/src/ws.ts`。类型定义放在新文件 `<repo>/packages/contracts/src/bottega.ts`。

| 方法名                                    | 输入                                                                    | 输出                                 | 说明                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------- |
| `projectDb.query`                         | `{ projectId, sql, params, limit, offset, withRecordIdentity? }`        | `{ rows, hasMore, recordIdentity? }` |                                                                         |
| `projectDb.exec`                          | `{ projectId, sql, params, source }`                                    | `{ changes, lastInsertRowid }`       |                                                                         |
| `projectDb.updateRow`                     | `{ projectId, table, tableId, key, recordRevision, columns, source }`   | `{ status, record?, committed? }`    | 服务端构造参数化条件 `UPDATE`，同事务核验记录身份、字段改型与触发器结果 |
| `projectDb.migrate`                       | `{ projectId, name, sql, tables?, source }`                             | `{ id }`                             | `source` 可为 `agent`、`app:<appId>` 或 `user`                          |
| `projectDb.tables`                        | `{ projectId }`                                                         | 表的数组（含 `tableId`）             |                                                                         |
| `projectDb.subscribe`                     | `{ projectId, tables }`                                                 | `ProjectDbChanged` 的流              | 流式 RPC                                                                |
| `apps.list`                               | `{ projectId?, baseCatalog? }`                                          | `AppSummary[]`                       | 不给 `projectId` 时返回所有项目的 App 和全局 App                        |
| `apps.get`                                | `{ projectId, appId, embedOrigin? }`                                    | `AppDetail`                          | 包含清单和已签名的入口地址、附件地址前缀                                |
| `apps.pin`                                | `{ projectId, appId, pinned, route? }`                                  | `{}`                                 | 固定到 sidebar                                                          |
| `apps.remove`                             | `{ projectId, appId }`                                                  | `{}`                                 | 删除工作文件夹和全部版本。不删除数据                                    |
| `apps.publish`                            | `{ projectId, appId }`                                                  | `{ version }`                        | 第 3.1 节的发布步骤。不运行检查                                         |
| `apps.versions`                           | `{ projectId, appId }`                                                  | `AppVersion[]`                       | 从新到旧                                                                |
| `apps.restore`                            | `{ projectId, appId, snapshotId }`                                      | `{}`                                 | 第 3.1 节的恢复步骤                                                     |
| `apps.resolveAiSelections`                | `{ ref, version }` 或自建 App 设置的 `AppRef`                           | 可用选项和各档实际目标               | 仅宿主，不发送正文                                                      |
| `apps.aiCall`                             | `{ ref, version, expectedSelection, name, input }`                      | `{ result }` 或 `{ status }`         | 第 11.3 节                                                              |
| `apps.agentRun`                           | `{ projectId, appId, document?, prompt, title }`                        | `{ threadId }`                       | 第 11.2 节                                                              |
| `apps.getSettings`                        | `AppAiTarget`                                                           | `AppSettings`                        | 第 11.3 节                                                              |
| `apps.setSettings`                        | `{ ...AppAiTarget, settings }`                                          | `{}`                                 | 第 11.3 节                                                              |
| `apps.aiLog`                              | `AppAiTarget`                                                           | 最近 50 次 AI 调用的记录             | 第 11.1 节                                                              |
| `apps.reportError`                        | `{ projectId, appId, version?, report, recentCalls? }`                  | `{}`                                 | 第 6.5 节。`recentCalls` 最多 20 条。带版本时忽略旧页面的记录           |
| `apps.errors`                             | `{ projectId, appId }`                                                  | `{ errors, recentCalls }`            | 第 6.5 节                                                               |
| `apps.clearErrors`                        | `{ projectId, appId }`                                                  | `{}`                                 | "忽略"按钮                                                              |
| `apps.subscribe`                          | `{}`                                                                    | App 列表变更的流                     | sidebar 用                                                              |
| `files.put`                               | `{ projectId, name, bytes }`                                            | `{ id, url, type?, size? }`          | 服务端魔数优先嗅探媒体类型并核实字节数                                  |
| `spaceFolders.list`                       | 无                                                                      | `SpaceFolderCatalogSnapshot`         | 列出所有项目文件夹与个人草稿文件夹及其成员关系                          |
| `spaceFolders.create`                     | `{ projectId?, name, description?, parentId?, defaultDesignSystemId? }` | `SpaceFolderSummary`                 | `projectId` 为 `null` 或省略表示个人草稿文件夹                          |
| `spaceFolders.update`                     | `{ id, name?, description?, parentId?, defaultDesignSystemId? }`        | `SpaceFolderSummary`                 | 校验同项目边界、防环及 Design System 兼容性                             |
| `spaceFolders.delete`                     | `{ id }`                                                                | `SpaceFolderDeleteResult`            | 事务内非破坏删除：子文件夹与直属成员上移至父文件夹或顶层                |
| `spaceFolders.moveItems`                  | `{ items, folderId }`                                                   | `{ folderId, movedCount }`           | 移动 Open Artifact 或 Base 表；`folderId: null` 移回顶层                |
| `spaceFolders.resolveDefaultDesignSystem` | `{ folderId? }`                                                         | `ResolvedDefaultDesignSystem`        | 按当前文件夹→最近祖先链解析，不设全局或项目级默认                       |
| `spaceFolders.subscribe`                  | 无                                                                      | `SpaceFolderChanged` 的流            | 文件夹、成员关系与默认 Design System 变更实时通知                       |

```ts
type AppSummary = {
  projectId: string;
  projectName: string;
  appId: string;
  name: string;
  description: string;
  icon: string;
  pinned: boolean;
  builtIn: boolean;
};

type AppDetail = AppSummary & {
  manifest: AppManifest; // 第 3 节
  entryUrl: string; // 已签名的 App 入口地址
  fileUrlPrefix: string; // 同一项目的已签名附件地址前缀
  accessExpiresAt: number; // 签名地址到期的 Unix 毫秒时间
  snapshotId: string; // 当前快照的标识
  activationId?: string; // 新宿主签发。即使恢复到相同快照也会变化，旧文档不能沿用
  version: number; // 当前版本的显示编号。内置 App 为 0
  runtimeVersion: string;
};
```

`baseCatalog` 为真时，Base 的摘要附上索引中的表。空数组表示索引已知且无表。Base 调用 `apps.pin` 时使用 `table/<表名>`。Pull Requests 和 Issues 的添加状态只存在于客户端。

`apps.migrationWarnings` 接受 `{ projectId, table, column? }` 并返回受影响的 App 名称。它仅读取已发布的清单。

权限沿用服务端已有的 scope。读操作需要 `orchestration:read`。写操作、迁移、`apps.aiCall`、`apps.agentRun`、`apps.setSettings`、`apps.publish`、`apps.restore` 需要 `orchestration:operate`。

服务端的模块：

| 文件                                                                | 职责                                                                        |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `<repo>/apps/server/src/projectDb/ProjectDb.ts`                     | 服务接口、项目锁、变更发布                                                  |
| `<repo>/apps/server/src/projectDb/ConnectionWorker.ts`              | 每个项目一个子进程，4.1 的时间限制                                          |
| `<repo>/apps/server/src/projectDb/worker/Connection.ts`             | 打开数据库、执行查询和写入                                                  |
| `<repo>/apps/server/src/projectDb/worker/SqlPolicy.ts`              | 4.3 的 SQL 限制                                                             |
| `<repo>/apps/server/src/projectDb/worker/Migrator.ts`               | 4.4 的步骤                                                                  |
| `<repo>/apps/server/src/projectDb/Changes.ts`                       | 4.5 的广播                                                                  |
| `<repo>/apps/server/src/apps/AppRegistry.ts`                        | 读取每个 App 的当前版本，校验清单                                           |
| `<repo>/apps/server/src/apps/AppVersions.ts`                        | 第 3.1 节的发布、列出、恢复                                                 |
| `<repo>/apps/server/src/apps/AppAssets.ts`                          | 第 7 节的两个路由、注入、CSP                                                |
| `<repo>/apps/server/src/apps/ai/AppAi.ts`                           | 第 11.1 节                                                                  |
| `<repo>/apps/server/src/apps/ai/AppAgent.ts`                        | 第 11.2 节                                                                  |
| `<repo>/apps/server/src/apps/AppErrors.ts`                          | 第 6.5 节的记录                                                             |
| `<repo>/apps/server/src/apps/check/AppCheck.ts`                     | 第 9.2 节的检查                                                             |
| `<repo>/apps/server/src/bottega/spaceFolders/SpaceFolderService.ts` | Space 文件夹域逻辑、同项目边界、默认 Design System 继承解析与变更流         |
| `<repo>/apps/server/src/bottega/spaceFolders/SpaceFolderStore.ts`   | 主机 SQLite `bottega_space_folders` / `bottega_space_folder_items` 事务存储 |

### 8.1 聊天链接预览

`POST /api/link-preview` 接受 `{ url }`，需要 `orchestration:read`。结果是网页的标题、摘要和可选封面，或直接链接到的图片。无法预览时返回 `null`。图片以受大小限制的 Base64 数据随 HTTP 响应返回。

客户端在浮卡打开时发出请求。主机只读取公开的 HTTP(S) 地址，对每次跳转和封面请求执行相同的地址检查。请求不携带会话凭证。工作区图片沿用 `assets.createUrl` 和文件读取权限。

### 8.2 输入框暂存

用户点击「暂存」时，当前对话所在的主机保存这条内容。每台已连接的电脑通过 `promptStash.subscribe` 接收各主机的暂存，在输入框显示同一份内容。保存、订阅、取回都要求 `orchestration:operate` 权限。普通输入框草稿留在本机。

`promptStash.save` 按条目 ID 去重。`promptStash.take` 按请求 ID 确认取回或删除。多台电脑同时取回时，只有第一台成功，同一请求断线后可以重试。取回到另一台主机的对话时，客户端先从原主机读取附件，再交给目标对话上传。

### 8.3 Space 文件夹与默认 Design System

Space 文件夹保存在主机 SQLite（迁移 `005_SpaceFolders.ts`）的 `bottega_space_folders` 与 `bottega_space_folder_items` 两张表中，按项目隔离（`project_id` 为 `ProjectId` 表示项目内文件夹，`NULL` 表示个人草稿文件夹）。不设 Space 全局默认或项目级默认 Design System，默认 Design System 只保存在文件夹上，按「当前文件夹 → 最近祖先文件夹」解析并跳过已删除或当前工作区不可访问的制品。

成员身份规则：

- `kind = "artifact"` 时，`item_key` 为 `OpenArtifactId`。制品切换归属项目（例如个人草稿被对话认领，或所属对话迁移到其他项目）时，服务端自动清理与新项目不匹配的文件夹成员记录。
- `kind = "base"` 时，`item_key` 使用 `${encodeURIComponent(projectId)}:${encodeURIComponent(tableId)}`（`tableId` 取自 `_bottega_tables.table_id`，随 `ProjectDb.tables` 与 `base-index.json` 暴露）。重命名、迁移重建和软删除撤销（`trashTable` / `restoreTable`）均保留同一 `table_id`；`DROP TABLE` 或软删除期间新建同名表会获得新的 `table_id`，不会误继承旧成员关系。`spaceFolders.moveItems` 接受 `tableId` 或按 SQLite ASCII 规则（`nameKey`）匹配的 `tableName`。
- 权限：`spaceFolders.list`、`spaceFolders.resolveDefaultDesignSystem`、`spaceFolders.subscribe` 要求 `orchestration:read`；`spaceFolders.create`、`spaceFolders.update`、`spaceFolders.delete`、`spaceFolders.moveItems` 要求 `orchestration:operate`。

### 8.4 项目跨机转移契约、持久化、打包解包与制品登记

- **契约与能力位**：`<repo>/packages/contracts/src/bottegaProjectMove.ts`（经 `bottega.ts` 导出）定义首版传输上限（`PROJECT_MOVE_MAX_BYTES = 200 MiB`、`PROJECT_MOVE_CHUNK_BYTES = 8 MiB`、`PROJECT_MOVE_MAX_ENTRIES = 100_000`）、`ProjectMoveId`、`ProjectMovePhase`、`ProjectMoveBlocker`、`ProjectMoveSkippedItem`、`ProjectMoveManifest`（v1）、`SanitizedOpenArtifactRecord`、闭集设置白名单 `ProjectMoveSettingsWhitelist`（仅含 13 项安全项目偏好，严格排除 `defaultRuntimeMode`、`enableAgentBrowserAccess`、`enableAgentDeviceAccess`、模型选择、`providerInstances`、`mcpServers`、`disabledSkills`、`defaultAutoPull` 与 `defaultProjectScripts`）、`ProjectMoveCapabilitiesResult`、`ProjectMovePreflightResult`（含 `sameRepositoryOnTarget`）、`ProjectMoveStatus`、`MovedOutProjectNotice`、`ProjectMoveOriginMapping` 及错误类型（`ProjectMoveError`、`ProjectMovedOutError`、`ProjectMoveInProgressError`）。`ExecutionEnvironmentCapabilities.projectMove` 为可选布尔能力位，仅在服务端转移路由就绪后广播为 `true`。
- **宿主持久化（`006_ProjectMove.ts`）**：登记在 `bottega_host_migrations` 序号 6，创建 4 张 `WITHOUT ROWID` 表：`bottega_project_move_outgoing`（以 `project_id` 为主键保证单项目互斥）、`bottega_project_move_moved_out`（附 `idx_bottega_project_move_moved_out_root` 索引）、`bottega_project_move_incoming`（接收账本与终止墓碑）和 `bottega_project_move_origin`（按 `(source_environment_id, source_project_id)` 唯一映射）。
- **只读缺库预检与 Git 探测**：`<repo>/apps/server/src/bottega/projectMove/preflightDb.ts` 仅使用 `lstat` 与 `O_RDONLY | O_NOFOLLOW` 判定 `has_db`、`blank_never_used_base` 或 `blocked_missing_db`（缺失 `data.db` 时，只要存在侧文件、非空或损坏的 `base-index.json`、`migrations/*.sql` 或非空 `backups/` 即拦停并列出残留路径，全程绝不打开或创建 SQLite）。`<repo>/apps/server/src/bottega/projectMove/gitAvailability.ts` 以 `LC_ALL=C git --version` 探测 `probeGitAvailable()`，统一识别 `ENOENT` 与 macOS Apple Git 桩（`isUnavailableAppleGit`）。
- **工作区扫描过滤与 `.git/` 清洗**：`<repo>/apps/server/src/bottega/projectMove/filter.ts` 以只读 `lstat` 遍历单目录工作区（绝不跟随符号链接），保留边缘空白文件名与名为 `target`/`venv` 等缓存同名的 App 根目录、检测跨平台不安全路径/大小写冲突/嵌套 `.bottega/` 子项目、跳过依赖缓存目录（主目录及 `.bottega/apps/<appId>/` 内）、`.env*` 与助手本地覆盖文件、非 `.git/objects/` 硬链接、两代 Git 检查点路径与 `.git/t3-checkpoint-indexes/` 及精确的 `.bottega/` 运行时临时/锁产物（完整保留 `.bottega/files/<sha256>.tmp` 等合法附件与已完成备份），并输出共享 Agent 配置路径、Top 占用大户与提交前工作区指纹。`<repo>/apps/server/src/bottega/projectMove/gitClean.ts` 预检裸仓库、外部 worktree、submodule、本地路径 remote、外部对象 alternates、未完成 Git 操作与损坏仓库；要求全新隔离暂存目录清洗 `.git/`（绝不改动源工作区 `.git/` 或误删已有目录），移除 `.git/hooks/`、`worktrees/`、`config.worktree`、`logs/`、`rr-cache/`、`FETCH_HEAD`、`ORIG_HEAD`、源 `index`、`t3-checkpoint-indexes/` 与两代检查点引用（松散及 `packed-refs`），剥离 `.git/config` 危险及宿主机专属项，并在本机可用 Git 时执行 `git gc --prune=now` 与 `git reset --mixed HEAD` 重建干净索引；支持无 Git 目标机方案 A（`stripGit: true` 跳过 `.git/`）。
- **流式打包与独立流式解包**：`<repo>/apps/server/src/bottega/projectMove/archive.ts` 基于已过滤清单、外部 `VACUUM INTO` 快照（绝不读活跃 `data.db` 及 WAL 侧文件）与清洗后的 `.git/` 以独占方式流式生成无压缩 POSIX `tar`，复用 `AppVersions.readCurrent` 严格校验每个已发布 App 并直接从实际打包路径推导 `sharedAgentConfigPaths`，产出通过 `ProjectMoveManifest` 校验的清单；接收侧要求全新暂存目录，直接串联分片文件或 `Readable` 流经 `tar.Parser` 边读边解包（严禁复用 `HandoffScratch.unpack`，保证 `2.0x` 磁盘峰值），强制拦截路径遍历、绝对路径、反斜杠/冒号/NUL、非普通文件/目录、特殊权限位（`0o7000`）、大小写冲突、`.git/hooks`/两代检查点/`t3-checkpoint-indexes`/worktree 元数据及残留危险 `.git/config`、SQLite 侧文件、超限/压缩/归档炸弹与重复路径，并校验 `manifest.files` 大小/SHA-256/权限位、`totalArchiveBytes`、Git 包含状态、`sharedAgentConfigPaths`、只读 SQLite `PRAGMA integrity_check` 与 `_bottega_tables` 元数据以及每个 `publishedApps` 的当前版本与双哈希（流中断或校验失败立即中止解析并仅清理本次新建的暂存目录）。
- **Open Artifact 扫描与无重启原子登记**：`<repo>/apps/server/src/bottega/projectMove/openArtifactReg.ts` 只读扫描 `<openArtifactHome>/artifacts/*.json`，阻断落盘在 `<workspaceRoot>/.bottega/artifacts/` 之外的项目制品并将主目录内记录脱敏为 `SanitizedOpenArtifactRecord`；目标侧在不修改 `@openartifactsai/cli` 补丁、不放宽托管模式 409、不重启 Daemon B 的前提下，支持崩溃恢复重放幂等（识别指向同一制品目录的已有登记并复用原/重映射 ID），对新记录检查 `trash/` 并采用临时文件 + `link`（`0o600`）原子无覆盖发布（碰撞 `EEXIST` 时自动重分配新 `OpenArtifactId` 并原子更新 `.artifact.json`），返回 `{ registeredIds, idRemap }`（第 1 步不迁移 Space 文件夹，预留 `idRemap` 扩展位；同批中途失败仅回滚本批独占新建的记录与 `.artifact.json` 修改）。
- **统一跨服务围栏（`ProjectMoveFence`）**：`<repo>/apps/server/src/bottega/projectMove/ProjectMoveFence.ts` 启动时从宿主 SQLite `bottega_project_move_outgoing` 与 `bottega_project_move_moved_out` 水合内存索引（`Map<ProjectId, FenceEntry>` 与规范化 `workspaceRoot -> moved_out` 索引），并追踪各项目在途写操作（`trackWrite` / `drainProjectWrites`）。接入 6 处边界：`ProjectDb` 拦截全部写接口同时放行 `query`/`tables` 只读访问并跳过 `base-index.json` 刷新；`AppRegistry` 拦截工作目录与版本写入并放行只读列出与资产读取；`ProjectService` 拦截 `update`/`delete`、对命中 `moved_out` 目录的 `create` 返回结构化 `ProjectMovedOutError`、从活跃列表与 WS Shell 流过滤 `moved_out` 项目（绝不调用级联删历史对话的 `ProjectService.delete(force: true)`）；`Orchestrator` 与 `ThreadLaunchService` 拦截向围栏项目建对话与发消息同时放行历史读取；`ScheduledTaskService` 在执行 `gateScript` 前直接跳过定时触发、拒绝 `runNow` 并将 webhook 判为 `disabled`；`VcsStatusBroadcaster`（`VcsAutoPullPolicy`）与 `serverRuntimeStartup`（`autoPullProjects`）显式关闭围栏项目的自动拉取。
- **A → B 专用 Peer HTTP 协议（`peerHttp.ts`）**：`<repo>/apps/server/src/bottega/projectMove/peerHttp.ts` 挂载于 `/api/peer-link/project-move/*`（严禁复用 `/api/attachments/upload/*`），提供 6 条路由：`GET /capabilities`（`write`）、`POST /init`（`write`，校验 200 MiB 上限与目标剩余空间 `>= 2 * totalArchiveBytes + 256 MiB`）、`PUT /:moveId/chunks/:index`（`write`，每片实时验权、上限 8 MiB、流式写入 `.part.tmp` + `X-Chunk-Sha256` 校验 + 原子 `rename`）、`POST /:moveId/commit`（`write`，`BEGIN IMMEDIATE` 事务互斥校验后 fork 后台 fiber 立即返回 `202 Accepted`）、`GET /:moveId/status`（`read`）与 `POST /:moveId/abort`（`write`，`BEGIN IMMEDIATE` 写入持久化 `aborted` 墓碑并清理暂存）。`admitProjectMovePeer` 拒绝含 `Origin` 头的浏览器请求（`403 origin_not_allowed`）、每次请求实时调 `EnvironmentAuth.authenticateMcpClient` 验权（撤销立即 `401`/`403`）、校验 `client.peerLink === true` 与 `linkedEnvironments !== false`、写路由要求 `client.access === "full-access"` 且受托管策略 `maxRuntimeMode` 与 `T3-Mode-Limit`（需放行 `full-access/default`）约束，并在响应附带 `cache-control: no-store` 与 `T3-Link-Expires-At`。
- **目标接收状态机与隔离（`ProjectMoveReceiver` + `sharedConfigQuarantine.ts`）**：`<repo>/apps/server/src/bottega/projectMove/ProjectMoveReceiver.ts` 后台 commit fiber 串联分片调用 `unpackProjectArchive`、必要时调用 `protectProjectFolder`、在 `ManagedProjectFolders.namedProjectsRoot` 避重分配 `finalDir`（同名活跃项目自动命名为 `${title} (from ${sourceLabel})`），按两阶段原子提交先持久化 `state = 'dir_moved', final_dir` 再 `fs.rename`，继而幂等登记项目、仅迁入 13 项白名单设置并**显式覆盖 `defaultAutoPull: false` 与 `defaultProjectScripts: []`**、经 `<repo>/apps/server/src/bottega/projectMove/sharedConfigQuarantine.ts`（含 `opencode.json`/`opencode.jsonc` 宽松 JSONC 解析且不可读/畸形配置失败关闭）将工作区共享 Agent 配置声明的 MCP 服务写入项目隔离文件并合入 `ProviderSessionManager` 的 `disabledAgentMcpServers`（OpenCode 适配器通过 `<repo>/packages/shared/src/bottega/openCodeMcpQuarantine.ts` 在启动前阻断）、调用 `registerMovedOpenArtifacts` 与 `OpenArtifact.notifyLibrary()`、写入/覆盖 `bottega_project_move_origin` 并推进 `committed`。启动恢复 `recoverIncomingOnStartup` 清理中断的 `receiving`/`committing` 并幂等补完 `dir_moved`。
- **源端协调状态机、WS RPC 与提议等待态（`ProjectMoveCoordinator` + `wsHandlers.ts`）**：`<repo>/apps/server/src/bottega/projectMove/ProjectMoveCoordinator.ts` 实现 `preflight`、`start`（主键 `project_id` 唯一租约、记录原本启用的定时任务与 `autoPull`、排空在途写、复查后 `VACUUM INTO` + 清洗 `.git` + 打包分片上传、提交前复核工作区指纹、**先持久化 `commit_pending`** 再发 `/commit` 轮询收敛、`finalizing` 单事务落盘 `moved_out` 并删活跃租约）、`cancel`（`commit_pending` 取消先落盘 `cancel_requested = 1, phase = 'cancelling'` 后硬性禁止重发 `/commit`，仅经 `/status` + `/abort` 墓碑收敛）、`recheck`、`exportReadOnlyArchive`、`subscribe` 与 `recoverOutgoingOnStartup`（覆盖全部 9 组断电/取消收敛）。`<repo>/apps/server/src/bottega/projectMove/wsHandlers.ts` 挂载 11 个 `bottega.projectMove.*` WS RPC 方法：`preflight`、`start`、`cancel`、`recheck`、`acceptProposal`、`declineProposal` 要求 `orchestration:operate`（其中 `start` 与 `acceptProposal` 额外硬性拒绝 MCP / agent 会话，仅限人工客户端会话）；`getStatus`、`subscribe`、`listMovedOut`、`listOrigins`、`exportReadOnlyArchive` 要求 `orchestration:read`（其中 `exportReadOnlyArchive` 传入自定义 `destinationPath` 时额外要求 `filesystem:write`）。`ServerEnvironment` 在服务端能力位广播 `projectMove: true`。

### 8.5 对话生成图片副本与可恢复异步回写

- **宿主持久化（`007_BasePendingWritebacks.ts`）**：登记在 `bottega_host_migrations` 序号 7，创建 `bottega_base_pending_writebacks`（`WITHOUT ROWID`）及三个部分唯一索引：`idx_base_pending_item`（`(thread_id, run_id, source_item_id)`）、`idx_base_pending_req`（`(thread_id, run_id, request_id)`）和 `idx_base_pending_unbound`（同轮最多 1 条无 `request_id` 的未绑定 `armed` 待办）。
- **回复内图片的副本**：智能体回复完成、入库之前，`<repo>/apps/server/src/assets/MediaCopies.ts` 把回复用 Markdown 嵌入的本地图片复制到 `attachmentsDir/media-copies/`，单张上限 50 MB，每条回复前 32 张。消息和时间线条目的 `mediaCopies` 按图片键记录副本名。每条回复各存一份，原文件之后被删除或覆盖，旧回复仍显示当时的图。客户端把副本名放进 `media-file` 资源的 `copy` 字段请求，因此沿用读取主机文件的权限，不能用附件编号读取。访客只能读取已发给他的回复所列的副本。删除对话时清除其全部副本，存活分支仍显示的除外。
- **副本登记、安全解析与引用回收**：`<repo>/apps/server/src/bottega/threadGeneratedMedia.ts`（及 `<repo>/apps/server/src/bottega/codexGeneratedMedia.ts` 适配薄层）在生图完成时以 `createDeterministicAttachmentId(threadId, "img-gen:" + item.id)` 结合 `mediaSniff.ts` 规范后缀幂等拷贝至 `serverConfig.attachmentsDir`，并将 `threadAttachmentId` 写入 `image_gen.imagegen` 条目的 `output`（绝不触碰 `<project>/` 与 Base 表）。`AssetAccess.ts` 通过 `resolveMediaPathAttachmentId` 将生图临时 `savedPath` 透明回退至持久化的对话副本（跨临时文件清理、重启与存活 run fork）；`attachThreadAttachmentToProject` 对 `threadAttachmentId` 校验精确对话所有权与生图条目来源（拦截普通对话附件及段名碰撞的跨对话读取）。`attachmentStore.ts` 与 `ProjectionStore.ts` 将其纳入 `runAttachmentIds` 与删对话 GC；删对话时 `ResourceCleanupService` 取消待办与重试、`ProjectionMaintenance` 在清理阶段删除待办元数据行，保留存活分支引用且绝不影响已入库 `<project>/.bottega/files/` 的文件。
- **明确归属边界、冷只读预检与三窗口恢复**：`bottega_base_update_attachments` 的 `onGeneratedImage` 仅接受活动 run 且提供生图钩子的提供方（当前为 Codex 无 `requestId` 串行模式，拒绝无活动 run 的后台子代理、不支持的提供方及 Codex 上的 `requestId`）；同 `operationId` 重放返回实际作业状态。无 `requestId` 的绑定必须满足宿主显式确认 `attribution: "exclusive_serial"` 且同轮无竞争候选图或带 `requestId` 待办；无法确证归属时绝不猜测入表，保留 `threadAttachmentId` 供显式入库。回写执行前先调用只读 `ProjectDb.verifyAttachmentTarget`（冷连接或缺失数据库时走独立只读 worker `verifyAttachmentTargetReadOnly`，绝不打开 writer 或重建 `data.db`）核验表、行存在性、`recordRevision` 与附件列类型：复制前失效立即置 `failed` 且零落盘；通过后复用 `putAttachmentFromVerifiedFile` 拷入项目盘并立即持久化 `project_file_id / type / size / display_name`，再以原 `operation_id` 调用 `ProjectDb.updateAttachments`，并在持久化确定性聊天写回事件后再置宿主待办为 `completed`（覆盖领取后、入库后、提交后及事件落盘前崩溃恢复，服务端经 `ThreadGeneratedMedia.layerStartup` 后台非阻塞执行 `recoverPendingBaseWritebacks()`）。
- **三端两态对话展示**：图片落入对话存储展示「Image generated」；武装等待回写展示「Waiting for generated image」（并在终态后同步对账原始武装条目，`baseRouteForTool` 对未提交或已终态的待办返回 `undefined`）；仅在 `ProjectDb.updateAttachments` 事务提交并返回验证后的 `record: BaseRecordRef` 后展示「Saved to table」。工具行右侧不再渲染「在 Base 里打开」入口，对话内统一通过新建表卡片、回复底部卡片与右侧面板 / 移动端检查器进入 Base。

### 8.6 Connect 设备登录提醒

- 主机迁移 `010` 将登录事件与设备授权分开。只接受经中继签发的账号和登录标识。访问快照中的 `AuthConnectDevice.notice` 提供随机事件标识、发生时间、是否明确批准、是否重新授权和身份是否已核验。重连、改地址和切换路线沿用原事件。审批沿用各主机自己的配对请求。
- **一次登录只提醒一次。** 客户端按设备密钥和登录标识合并提醒，不论这次登录到达几台电脑。标题写设备名，正文写可使用的电脑数量。重新授权另算一次。用户打开提醒时，按电脑列出其中仍然有效的登录，可逐台断开。选择「是我的设备」对这次登录到达的所有电脑生效，只要有一台保存成功就算完成。连接页不显示登录历史。
- **新电脑不报告账号里原有的设备。** 客户端在本机记住第一次看到每台电脑的时间和已知的登录。第一次看到时已有的登录，以及之后 10 分钟内到达的登录，都不提醒，因为账号里的设备会在电脑加入后陆续连上。之后才连上的旧设备，凭其他电脑的记录认出。原有设备上仍会提醒一次新电脑的登录。代价是陌生设备若在这 10 分钟内到达，只有其他客户端会提醒。
- **后加入的电脑不能替先加入的电脑作证。** 一台电脑报告的登录，只对同期（10 分钟内）或更晚加入的电脑有效，经其他电脑转述也一样。否则盗用账号的人加入一台电脑，就能隐藏自己在其他电脑上的登录。用户在本客户端关闭或确认的结果对所有电脑有效。
- **中继回执只对那台电脑上的那次登录有效。** 中继不说明确认来自哪台电脑，所以 `recognized` 和其他客户端的确认都不能消除另一台电脑上的提醒。用户在一个客户端确认时，会给这次登录已到达的每台电脑写回执，其他客户端随之消除。确认之后才连上的电脑，其他客户端可能再提醒一次。
- 已知的登录不再查询中继，用户正在查看的除外。
- 手机顶部一次只显示一条提示。设备离线和连接失败优先于登录提醒，因为登录提醒会一直保留到用户处理。
- `POST /api/auth/connect-devices/notices` 只接收 `eventId` 和 `inspect | read | confirm`。主机要求 `access:write` 并检查有效会话、账号、登录和密钥。只有早于事件受信任的本机桌面会话或同账号另一台既有管理设备能写回执。查看和关闭只写本次已读。只有用户明确选择「是我的设备」才写确认。自动化和配对审批不代替这个动作。
- `POST /v1/environments/:environmentId/device-notices` 只接受目标主机的环境凭证。中继核对电脑绑定、账号删除状态及撤销记录。只有同账号、同次登录、同一密钥在其他仍绑定的主机上获得明确确认时，才返回 `recognized`。重新授权、身份不明、记录过期或同步失败保留安全提醒。主机用 `forget` 废止旧事件。字段与清理见 [隐私说明](privacy.md#connect-device-notices)。
- 隐藏 `connect-notice-sync` 会停止新增同步。主机仍保留本地安全提醒和逐机审批，旧事件清理和撤销继续执行。

### 8.7 Connect 登录撤销

Web、桌面和移动端构建使用 `T3CODE_CLERK_JWT_TEMPLATE=@session` 时，向 Clerk 请求当前会话令牌。中继校验签名、类型、时效和受众后，从会话的 `sid` 派生登录标识。命名模板仍用于旧部署。缺少可信登录标识时，客户端自报的标识不能证明已重新登录，也不能用于确认设备。

账号通过 `POST /v1/connect-revocations` 提交设备公钥指纹和本次登录标识，电脑另带环境标识。账号身份由中继认证。中继在同一事务中确定应确认的主机并保存版本。相同登录重复提交返回原进度。中继只向该账号返回结果。主机离线、无法管理或需要升级时，客户端保留这台电脑和原因。无法查全范围、送达中继、结束账号会话或完成清理时，客户端保留原账号的重试记录。

主机用环境凭据向 `/v1/environments/:environmentId/revocations/check` 提交账号和上次版本。中继核对链接及公钥，返回账号、环境、版本、核对时间、完整标志、记录数和本机未确认项。即使版本相同也重发未确认项。仅当版本相同且无未确认项时返回 `unchanged: true`。主机执行后向同路径下的 `ack` 提交账号、单项版本和执行结果。失败回执不能覆盖成功回执。签名的 `environment:check-state` 可携带 `revocationVersion`，只触发核对。签发证明中的 `signInId` 对应已验证账号会话的 `connectSignInId`。

发起端可提交 `expectedHosts`。中继通过 `unverifiedHosts` 返回无法核实的电脑。客户端清单不能增加或减少收件人。中继注销只匹配原登录创建的链接。

委派来源通过 `peerLinks.list` 读取 `pendingRevocations`。客户端先向接收端调用 `peerLinks.revokeRetired`，再向来源端调用 `peerLinks.confirmRevocation`。两端都要求 `access:write`。前者验证来源与旧会话，后者只清除对应待办。没有旧会话标识时，只允许核实已无相关授权。`t3_environment_unlink` 的 `pendingOnly` 只查进度。

### 8.8 Connect 访问期限与续期

`AuthAccessSnapshot.connectRevocationVersion: 1` 表示主机能按登录撤销访问。中继和每台主机仍需分别确认。主机启动、唤醒、收到通知及每隔 15 分钟补查。两小时从上次完整核对成功时起算，包含休眠和现有令牌的剩余时间。主机收到撤销立即执行。

完整核对后，主机在 `/oauth/token` 的 Connect DPoP 响应中加入 `connect_checked_at`。快照、令牌与订阅统一使用带毫秒的 UTC 时间。令牌剩余有效期 `expires_in` 为 1 到 3600 整秒。续期无法再推迟到期时间时，主机同时返回 `connect_renewal_capped: true`。等待可信核对时返回 HTTP 503 和 `code: "connect_check_pending"`。明确拒绝时返回 HTTP 401 和 `connectRefusalReason`。

`connect_checked_at` 也表示已认证的 Connect 会话可调用 `bottega.connect.subscribeChecks`。客户端向 `WS_METHODS.subscribeConnectChecks` 发送 `{}`，先收到最近的完整核对结果 `{ checkedAt: string }`，再收到后续结果，即使撤销清单未变。较新的核对时间允许再试一次续期，不能自行延长会话。

客户端随 DPoP 令牌保存登录标识、已验证的 HTTPS 隧道来源、核对时间及可选的期限标志。有效期从请求发出时算起。发现的直连地址核对身份后可换取初始凭据，但不能证明隧道身份。`connect-lan-renewal` 只控制直连能否经同次登录已验证的 HTTPS 隧道向支持核对的主机续期。一直走局域网的设备还没用过隧道，续期时先经 HTTPS 读取隧道另一端的环境标识，一致后才发送令牌，并记为已验证。核对和续期合计最多等 4 秒，失败时改向中继申请。因此中继或账号登录服务中断时，只要隧道可达，局域网连接可继续使用，直到主机的两小时撤销核对期限。关闭后仍遵守原期限。写入或移除凭据时先比对当前记录，防止迟到的响应覆盖新登录。

### 8.9 Connect 连接状态

每台电脑的连接管理器独占重试。各端读取 `SupervisorConnectionState.recovery` 和 `EnvironmentConnectionPresentation.recovery`。其中 `startedAt` 是中断开始时间，`silentRounds` 只计当前网络下所有合格路线都没有响应的完整轮次，`retryAt` 是下一次尝试时间，`issue` 区分暂不可达、授权等待、无适用路线和同步中。只有连续两轮无响应且中断至少 30 秒才报告暂不可达。本机离线由网络状态单独报告。连接正常时保留最近一轮的诊断结果，清零中断计时和轮数。

`ConnectionRouteResult` 只携带路线类别、授权来源、目标核对结果、阶段、结果、结构化原因和检查时间。它不携带地址、令牌或原始错误文本。账号发现只能向已启用、未移除且经活动会话核实账号与隧道归属、权限足够的独立连接追加受管路线。原连接、路由授权来源和访问方向保持独立。

### 8.10 Connect 委派与任务追踪

`packages/contracts/src/bottegaPeerLink.ts` 约定单向委派的核验结果。接收端在 `POST /api/peer-link/check` 核对原会话、双方环境标识和既有权限。`peerLinks.list` 只有在 `authorization` 为 `verified` 时才表示授权已核实。地址能响应、旧版不支持核验或尚未读取会话列表都不能证明授权有效。重试不会续期或重新配对。

`peerLinks.updateRoutes` 需要 `access:write`。来源端只接受当前受管委派的地址版本，新地址核实后才可用。过期的探测结果不得改变新授权。普通连接错误与旧授权撤销失败分别保存。升级前未完成的撤销使用本地引用，不能指向现有授权。

来源端在发起委派前记录调用方范围内的请求、父任务和目标。回复丢失后只向原电脑查询首次执行结果。相同请求重复到达时返回已记录的任务或待核实状态。更换目标、父任务或内容后不能复用原请求标识。存储与清理见[隐私说明](privacy.md#delegation-recovery)。

## 9. MCP 工具

工具集放在 `<repo>/apps/server/src/mcp/toolkits/` 下。每个工具集两个文件：`tools.ts`（定义）和 `handlers.ts`（实现）。在 `<repo>/apps/server/src/mcp/McpHttpServer.ts` 里注册。参照 `toolkits/theme/`。

注意：

- 没有参数的工具必须省略 `parameters`。
- 每次增加或修改工具后，更新 `<repo>/apps/server/src/provider/agentContextBudget.json`。
- 工具描述保持一句话。详细说明在 skill 里。
- 工具作用于调用它的对话所在的项目。对话不属于项目时，作用于"个人"数据库。
- `base` 工具集必须直接出现在每个 provider 的工具列表里。它不能只通过工具搜索（deferred exposure）取得。
- 服务端给每个对话一段常驻说明（见 9.3）。Skill 注入（第 12 节）完成之前，它是 agent 知道"用项目数据库记录数据"的唯一来源。
- 支持 HTTP MCP 的本地命令 ACP agent 可在 provider 配置中设置 `mcpTransport: "http"`。注册的 agent 仍按其已有的方式选择传输。

### 9.1 `base` 工具集

| 工具                              | 输入                                                                                                        | 输出                                                                                                                                                                   | 描述（写入工具定义）                                                                                                                             |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bottega_base_list_tables`        | 无                                                                                                          | `{ tables: [{ name, tableId?, description, groupLabel, columns: [{ name, type }], rowCount }] }`                                                                       | List the project database tables and their purposes before creating a table.                                                                     |
| `bottega_base_query`              | `{ sql, params?, limit?, withRecordIdentity? }`                                                             | `{ rows, hasMore, record?, recordIdentity? }`                                                                                                                          | Run one read-only SQL statement on the project database.                                                                                         |
| `bottega_base_exec`               | `{ sql, params? }` 或 `{ rowUpdate: { table, tableId, key, recordRevision, columns } }`                     | `{ changes, lastInsertRowid, record? }` 或 `{ status, record?, committed? }`                                                                                           | Run one INSERT, UPDATE or DELETE, or pass rowUpdate for guarded single-row edits.                                                                |
| `bottega_base_attach_file`        | `{ path?, threadAttachmentId?, name? }`（`path` 与 `threadAttachmentId` 二选一）                            | `{ id, name, type, size }`                                                                                                                                             | Store a project file or generated threadAttachmentId (up to 50 MB) as a Base attachment.                                                         |
| `bottega_base_update_attachments` | `{ table, tableId, key, recordRevision, column, add?, remove?, onGeneratedImage?, position?, operationId }` | `{ status, appliedAt?, attachments?, attachmentsAtApply?, record? }` 或 `{ status: BasePendingWritebackState, jobId, operationId, requestId?, lastError?, replayed? }` | Update a Base record's attachments immediately or arm onGeneratedImage for the next generated image.                                             |
| `bottega_base_create_table`       | `{ name, description, groupLabel?, sql, fields? }`                                                          | `{ migrationId }`                                                                                                                                                      | Create a new table using one CREATE TABLE statement, a purpose description, and optional column metadata (display label, kind, options, hidden). |
| `bottega_base_migrate`            | `{ name, sql, tables? }`                                                                                    | `{ migrationId, warnings: string[] }`                                                                                                                                  | Change the project database schema with an automatic backup.                                                                                     |

`bottega_base_query` 的 `limit` 默认 100，最大 500。

`bottega_base_create_table` 在同名表存在时返回错误，信息里包含已有表的用途说明。`fields?` 与 `bottega_base_migrate` 中的 `tables[].fields` 接受 `[{ column, label?, kind?, options?, hidden? }]`，用于在同一迁移事务内为新建表或已有表写入 `_base_fields` 元数据（省略的属性在冲突更新时保留原值，新建行时按默认规则推断）。

### 9.2 `app` 工具集

| 工具                  | 输入                        | 输出                                                   | 描述                                                                            |
| --------------------- | --------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `bottega_app_create`  | `{ id, name, description }` | `{ path }`                                             | Create an App skeleton in this project. Returns the folder to write files in.   |
| `bottega_app_check`   | `{ id, steps? }`            | `{ ok, findings: [{ level, message, file? }], shots }` | Check that an App loads and works. Fix every error before you finish.           |
| `bottega_app_publish` | `{ id }`                    | `{ url, version, previousSnapshotId }`                 | Publish a checked App as a new version. The user sees it in the sidebar.        |
| `bottega_app_errors`  | `{ id }`                    | `{ errors, recentCalls }`                              | Read the errors this App raised while the user used it. Call before you fix it. |

`bottega_app_check` 检查 App 能否使用，不只检查能否打开。

它运行两次：一次用只有表结构、没有数据的数据库副本，一次用带数据的副本。两次都使用内存中的副本，所以检查不会修改真实数据。检查使用 T3 已有的无头浏览器（`<repo>/apps/server/src/htmlRender/headlessChrome.ts`）。

声明 `projectFiles` 时，两轮各建一个合成项目目录，空库轮只读，交互轮按有效许可写入临时文件。检查仅提供模拟的 AI 和任务结果。独立安装包在发行前可用 `checkProjectArchive` 执行同样的检查，先核验本地 ZIP，使用临时记录库，不查询真实项目。运行时安装器仍只做静态检查。

`steps` 是 agent 给出的操作，最多 10 步，在带数据的那一次里执行：

```ts
type CheckStep =
  | { do: "click"; selector: string }
  | { do: "fill"; selector: string; value: string }
  | { do: "press"; key: string }
  | { do: "expect"; selector: string; text?: string; count?: number };
```

检查项：

| 检查                                                      | 级别                      |
| --------------------------------------------------------- | ------------------------- |
| `app.json` 存在并符合第 3 节                              | error                     |
| `entry` 指向的文件存在                                    | error                     |
| 页面加载，以及执行 `steps` 的过程中，没有未捕获的异常     | error                     |
| 页面加载，以及执行 `steps` 的过程中，没有失败的 SDK 调用  | error                     |
| `ai.call` 的输入和检查用模拟输出符合函数声明的 Schema     | error                     |
| App 代码没有直接修改页面地址或设置 HTML 自动跳转          | error                     |
| 每一个 `expect` 步骤成立                                  | error                     |
| 没有给出 `steps`，而 App 有按钮或表单                     | warning                   |
| 页面加载，以及执行 `steps` 的过程中，没有 `console.error` | warning                   |
| 页面使用了 `localStorage`、`fetch`、`XMLHttpRequest`      | error，信息说明应改用 SDK |
| `tables` 里列出的表存在                                   | error                     |
| `ai.functions` 的每一项符合第 11.1 节                     | error                     |
| 清单里有 `network` 字段，而 App 不是内置的                | error                     |
| 页面宽度 390 像素时没有横向滚动                           | warning                   |

`shots` 包含三张截图：没有数据时、有数据时、执行完 `steps` 后。Agent 用它们检查布局和空状态。

检查用的 AI 模拟结果通过正式输出校验后才会返回。检查无法生成合法结果时，可在 `output.examples` 提供一个符合 Schema 的示例。导航检查按 HTML 声明的加载方式解析外部脚本，区分浏览器的 `location` 和代码声明的局部变量。

`bottega_app_publish` 在最近一次检查不是 `ok`，或者工作文件夹在那次检查之后被修改过时，返回错误。否则执行第 3.1 节的发布步骤。在发布之前，用户看到的仍然是上一个版本。

检查使用静态文件副本。发布在锁内对本次暂存的文件内容进行校验，以确认它们与检查的副本一致。工具在发布结果中提供 App 页面的 URL、版本编号和发布前正在使用的快照 ID（首次发布时为 `null`），供客户端打开 App 和恢复。

`bottega_app_errors` 返回第 6.5 节的记录。

表结构的规则：`bottega_base_migrate` 的结果增加 `warnings` 数组。迁移删除或改名一张表或一列，而某个 App 的 `tables` 列出了这张表时，返回一条警告，写明受影响的 App。迁移仍然执行。

### 9.3 常驻说明

内容固定，不超过 80 个英文单词，计入 `agentContextBudget.json`：

```
This project has a built-in SQLite database. When the user asks to record, track, or look up
structured data (expenses, tasks, logs, contacts), use the bottega_base_* tools. Do not write the
data to files. Call bottega_base_list_tables first and reuse a table when its description fits.
```

Bottega 通过 MCP `initialize.instructions` 或 `server/discover.instructions` 向有 Base 工具访问权限的对话提供说明。Pi 的 MCP 桥把收到的说明附到 system prompt。脚本化 ACP 验收检查了说明和直出的五个工具。Claude Code、Codex 和 ACP 真人模型的采纳效果仍待验证。验收时在不带 skill 的对话里发送"帮我记一笔账：午饭 35 元"，确认模型调用 `bottega_base_*` 并把记录存进数据库。

### 9.4 `space-folders` 工具集

`bottega_space_folders` 保持按需发现（deferred，不加入常驻直出工具列表），以单工具多动作方式提供 `list`、`create`、`update`、`delete`、`move_item`、`set_default_design_system`、`resolve_default_design_system`。

安全与隔离规则：

- 所有动作严格限定在调用对话所属的 `caller.projectId` 内：`create` 始终写入 `caller.projectId`，`list` 仅返回本项目的文件夹、对当前工作区可见的制品、当前存活的 Base 表（含 `tableId` 与当前表名）以及可用的 Design System（含本项目工作区与无主的个人 Space 草稿 Design System），绝不泄露其他项目或个人草稿文件夹。
- 任何写动作在 `plan` 模式下返回 `capability_denied`。
- 跨工作区或不可访问的 `defaultDesignSystemId` 在 `list` 和 `update` 返回值中脱敏为 `null`，并在 `resolve_default_design_system` 中跳过。
- `bottega_open_artifact` 在 `quickstart`（针对 `design` / `slides`）与新建 `publish` 时接受可选 `folder_id`（转发给 daemon 前剥离）：`quickstart` 返回当前工作区可访问的 `default_design_system`；`publish` 在 `plan` 模式或更新已有 `url` 时拒绝 `folder_id`，并在制品创建后若目标文件夹已消失则保留已建制品、发出库变更通知并返回告警。

### 9.5 `projectMove` 工具集

`<repo>/apps/server/src/mcp/toolkits/projectMove/` 保持按需发现（deferred，不加入常驻直出工具列表），仅暴露 1 个工具 `bottega_project_move_propose`（入参 `{ targetEnvironmentId?: EnvironmentId, reason?: string }`），严禁向 agent 暴露开始转移或导入工具：

- 仅允许 Bottega 对话内的非 `plan` 写权限 agent 调用（拒绝外部 MCP 客户端、只读链接与 `isScratchProject`），运行只读 `preflight` 后在当前对话写入 `project_move_request` TurnItem 确认卡片。
- 用户在客户端确认卡片（`bottega.projectMove.acceptProposal`）时：若当前提议所在轮仍在运行且项目无其他活跃对话，卡片进入 `waiting_turn_end` 等待态；等待期间若用户向该对话发送新消息，`Orchestrator` 派发钩子立即将卡片置为 `expired`；轮次自然结束时由 `settleProposal` 重跑 `preflight` 并校验指纹未变后自动调用 `start`。

## 10. Base

Base 是内置 App，`id` 为 `bottega.base`。它的代码在 `<repo>/apps/base/`，构建产物随产品发布。它只使用第 5 节的 SDK。

### 10.1 Base 的表

由 Base 的 `base_metadata` 迁移创建，或者由 agent 按 `use-base` skill 用 `bottega_base_migrate` 创建。两者使用同一份定义，服务端在 `apps/server/src/projectDb/worker/SqlPolicy.ts` 里按它校验（第 4.2 节）：

```sql
CREATE TABLE _base_fields (
  table_name  TEXT NOT NULL,
  column_name TEXT NOT NULL,
  kind        TEXT NOT NULL,    -- text | number | checkbox | date | select | multiselect | url | file | attachment | location
  options     TEXT,             -- JSON. For select / multiselect: [{ "value": "food", "label": "餐饮", "color": "orange" }]
  position    INTEGER,
  hidden      INTEGER NOT NULL DEFAULT 0,
  label       TEXT,             -- Optional human-readable display name; physical column_name stays stable for SQL
  PRIMARY KEY (table_name, column_name)
) WITHOUT ROWID;

CREATE TABLE _base_views (
  id         TEXT PRIMARY KEY,
  table_name TEXT NOT NULL,
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL,     -- table | list | kanban | chart | gallery | map
  config     TEXT NOT NULL,     -- JSON, see 10.3
  position   INTEGER NOT NULL
);
```

`select` 和 `multiselect` 选项的 `color` 使用 Base 共享的 9 色色板（`blue`、`amber`、`green`、`violet`、`red`、`teal`、`orange`、`pink`、`gray`，并兼容常见别名如 `sky`、`emerald`、`purple`、`rose`、`cyan`、`yellow`、`grey`、`slate`、`neutral`）；省略或无法识别时按选项索引自动分配稳定色板。表格（含只读模式）、画廊、列表、看板和记录详情共用同一套彩色胶囊渲染；`FieldEditor` 为每个选项提供「自动 + 9 色圆点」选色并实时同步各视图。

这两张表在第一次需要写入它们时创建：用户修改列的展示名或类型，agent 建表/迁移时在表描述中传入列元数据 `fields`，或用户/agent 创建、修改视图。打开 Base 不创建它们。它们不存在时，Base 按第 10.2 节的默认规则显示，并且只读的会话也能使用 Base。已有 6 列 `_base_fields`（无 `label` 列）的旧库在打开写连接或通过迁移创建旧形态 `_base_fields` 时会自动补齐 `label TEXT` 列；冷只读路径缺失 `label` 列时按未配置处理。

创建它们的迁移必须给出用途说明（第 5 节 `db.migrate` 的规则），让 agent 能在 `bottega_base_list_tables` 的结果里理解它们。Base 自己的表列表不显示这两张表。

### 10.2 没有元数据时的默认展示

| SQLite 的列类型 / 列名规则                                                                                                                                          | 默认的 `kind` |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 声明类型含 `BOOL` / `BOOLEAN`，或列名以 `is_` / `has_`、`isX` / `hasX` 开头的 `INTEGER`                                                                             | `checkbox`    |
| `INTEGER`、`REAL`、`NUMERIC`、`DECIMAL`、`FLOAT`、`DOUBLE`                                                                                                          | `number`      |
| 声明类型为 `DATE` / `DATETIME` / `TIMESTAMP`，或列名是 `date` / `day`、以 `_at` / `_date` / `At` / `Date` 结尾的 `TEXT`                                             | `date`        |
| 列名是 `url` / `uri` / `link` / `website` / `homepage`，或以 `_url` / `_uri` / `_link` / `Url` / `Uri` / `Link` 结尾的 `TEXT`                                       | `url`         |
| 列名匹配 `(file\|skill\|script\|doc\|source\|note\|prompt)_path`（或其 `_*` 后缀）、对应 camelCase `*Path` 或 `filepath` / `project_file` / `projectFile` 的 `TEXT` | `file`        |
| 其他                                                                                                                                                                | `text`        |

未在 `_base_fields.label` 中设置展示名时，Base 按当前界面语言为通用列名（如 `id`、`title`、`status`、`url`、`created_at`、`updated_at` 等）显示本地化名称，对其他纯 ASCII `snake_case` / `camelCase` 标识符自动转为易读的词组（保留常见缩写大写），而对包含空格、连字符或非 ASCII 字符的列名保持原样。物理列名始终不变，查询、排序、筛选、CSV 导出与结构编辑仍基于物理列名。

没有任何视图时，Base 显示一个默认的表格视图。它不写入 `_base_views`，直到用户修改它。

### 10.3 视图配置

```ts
type TableViewConfig = {
  sort?: Array<{ column: string; dir: "asc" | "desc" }>;
  filter?: Filter[];
  groupBy?: string;
  hiddenColumns?: string[];
  columnWidths?: Record<string, number>;
  columnAggregations?: Array<{
    column: string;
    aggregate:
      | "sum"
      | "avg"
      | "median"
      | "min"
      | "max"
      | "range"
      | "stddev"
      | "earliest"
      | "latest"
      | "dateRange"
      | "checked"
      | "unchecked"
      | "percentChecked"
      | "percentUnchecked"
      | "filled"
      | "empty"
      | "percentFilled"
      | "percentEmpty"
      | "unique"
      | "mostCommon"
      | null;
  }>;
  rowHeight?: "compact" | "medium" | "tall" | "extraTall"; // 默认 "compact"
  // 以下两项为第 2 期预留透传键：views.ts 与 ViewEditor 解析并原样保留，第 1 期尚未开放对应界面能力
  mediaAspect?: "auto" | "16:9" | "9:16" | "4:3" | "1:1";
  orderColumn?: string;
};
type KanbanViewConfig = {
  groupBy: string; // Falls back to the first select column.
  cardTitle: string; // Falls back to the first visible text column.
  cardFields?: string[]; // An empty selection previews up to four fields and the first previewable cover.
  sort?: Array<{ column: string; dir: "asc" | "desc" }>; // Order within each group.
  filter?: Filter[];
};
type ChartViewConfig = {
  chart: "bar" | "line" | "pie";
  x: string;
  y: { column: string; aggregate: "sum" | "count" | "avg" };
  filter?: Filter[];
};
type ListViewConfig = {
  title: string;
  fields?: string[];
  sort?: Array<{ column: string; dir: "asc" | "desc" }>;
  filter?: Filter[];
};
type GalleryViewConfig = {
  title: string;
  coverMode?: "attachment" | "text" | "none"; // Optional; omitted falls back to legacy `image` or `"none"`.
  coverColumn?: string; // Attachment or text column when coverMode is `"attachment"` or `"text"`.
  image?: string; // Legacy attachment column alias when coverMode/coverColumn are omitted.
  fields?: string[];
  sort?: Array<{ column: string; dir: "asc" | "desc" }>;
  filter?: Filter[];
};
type MapViewConfig = { location: string; title: string; fields?: string[]; filter?: Filter[] }; // location: a location column
type Filter = {
  column: string;
  op: "eq" | "neq" | "gt" | "lt" | "contains" | "empty" | "not_empty";
  value?: SqlValue;
};
```

Agent 创建视图的方式：用 `bottega_base_exec` 向 `_base_views` 插入一行。表不存在时，agent 先用 `bottega_base_migrate` 按第 10.1 节的定义创建它。Skill 里给出这份定义和配置格式。

表格视图支持四档行高 `rowHeight`：`compact`（默认，桌面 `40px` / 手机 `44px`，单行截断）、`medium`（`72px` / `76px`，最多 3 行）、`tall`（`120px` / `120px`，最多 5 行）与 `extraTall`（`180px` / `168px`，最多 8 行）。非 `compact` 档位采用全列顶对齐。桌面端在视图工具栏切换行高，手机端放入 `MobileActionDock` 的字段面板四格分段器；可写会话持久化到 `_base_views.config.rowHeight`，只读会话仅在当前会话生效。`ViewEditor` 修改视图名称、列显示或配置时保留表格的 `rowHeight`、预留键 `mediaAspect` / `orderColumn` 以及画廊的独立 `sort`。画廊视图支持独立的 `sort` 配置（桌面工具栏与手机 `MobileActionDock` 排序面板均可用），与表格排序互不干扰。

表格视图的分组字段随视图保存。组内小计使用列底选择的计算方式，统计通过筛选的全部组员。所有视图都可用工具栏的「查找记录」搜索当前视图内的源记录。带完整主键的记录可以从链接重新打开。无主键的搜索结果可查看详情。

在表头拖动列的右边缘可调整列宽，也可以聚焦边缘后按左右方向键。列宽按表格视图保存，范围为 80 至 640 像素。未保存列宽时，常规或紧凑表格沿用原有默认列宽（桌面 `112 / 160px`、手机 `64–112px`）；仅在非紧凑且包含可见 `attachment` 列的富媒体表格视图中启用富媒体默认列宽（桌面 `attachment 196px` / `select 112px` / `text 268px`；手机 `<390px` 视口 `108 / 84 / 176px`，`≥390px` 视口 `112 / 86 / 186px`）。只读会话内的调整保留在当前页面。横向滚动时，选择框保持可见。首个可见数据列宽度不超过 240 像素时也会固定，表头、记录、小计与合计保持对齐。

### 10.4 写入规则

| 用户的操作                             | Base 的调用                 |
| -------------------------------------- | --------------------------- |
| 修改单元格与已有行（含附件增删与撤销） | `db.updateRow`              |
| 增加行、删除行                         | `db.exec`                   |
| 增加列                                 | `db.migrate`                |
| 修改列的展示类型、单选选项与配色       | `db.exec` 写 `_base_fields` |
| 创建或修改视图                         | `db.exec` 写 `_base_views`  |

桥固定了写入的来源，App 不能自己指定：`db.exec` 与 `db.updateRow` 记为 `app`，`db.migrate` 记为 `app:bottega.base`。

全部可编辑查询路径（表格、分组表格、列表、画廊、看板各泳道、地图分页与「查找记录」）对有主键的表均携带 `withRecordIdentity` 并绑定每行的 `tableId` 与 `recordRevision`（地图两页查询若分页间 `tableVersion` 或 `tableId` 变化则整次重读）。修改已有行统一经 `db.updateRow` 按被改列的原值、存储类型、`recordRevision` 与 `_base_fields.kind` 做列级乐观并发校验，非改动列的并发写入互不拦截；仅附件列并发变化时按严格解析重套增量并最多重试 3 次，触发器改写附件、字段改型或记录身份变更时中止并保留草稿。格内连续编辑从上一笔成功响应的 `committed` 推进主键、版本与基线。删除仍匹配读取时的整行快照与表版本。普通编辑保留原有 BLOB 的二进制类型，看板移动保留目标分组的存储类型。

在桌面表格中，点文本、数字、网址或日期即可在格内输入。非紧凑行高的文本列直接渲染多行 `<textarea>`（`Enter` 换行、`Cmd/Ctrl+Enter` 或离开单元格保存、`Esc` 取消，输入法组字期间不触发保存或跳转）；`compact` 行高对单行文本保持单行输入，但单元格已含换行符或粘贴含换行内容时自动展开浮层 `<textarea>` 以保留全部换行。Tab 和 Shift+Tab 保存并移至下一个或上一个可编辑单元格。复选框可直接切换，`select` 使用可搜索彩色胶囊菜单（`SelectCellMenu`）。多选、附件、位置和二进制值在桌面使用贴近单元格的编辑器。`RowEditor` 与触屏底部表单对非二进制文本列统一使用多行 `<textarea>`。

SQLite 的默认值、自动行号或触发器可以填充主键。新增记录在触发器执行后回查主键，主键为空时整笔写入回滚。生成列在表格和行编辑器中只读。Base 在 `STRICT` 表里用 `REAL` 添加数字列。

首版不提供删除列和修改列类型。

### 10.5 项目文件、附件与位置

| `kind`       | 列里存储的值                                                                                         | 说明                                                                                                                                                                                                                                                                                                                               |
| ------------ | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file`       | 项目内规范化相对路径纯文本，如 `.agents/skills/find-clean-domain/SKILL.md`                           | 指向当前项目工作区真实文件的实时引用（与 `attachment` 副本不同）。点击经 `ui.openProjectFile` 由服务端 `apps.resolveProjectFile` 校验路径与 `realpath` 边界后打开：对话右栏/多栏模式在右栏打开 Files 预览编辑，整页/Space/独立窗在侧栏打开 `FilePreviewPanel`，手机端推入原生 `NewTaskFile` 预览；无能力或权限时自动降级为静态标签 |
| `attachment` | JSON 数组：`[{ "id": "<files.put 返回的 id>", "name": "a.png", "type": "image/png", "size": 1234 }]` | 文件本身在 `<project>/.bottega/files/`；手动上传采用服务端核实返回的 `type` / `size`，页面按媒体类型渲染                                                                                                                                                                                                                           |
| `location`   | JSON 对象：`{ "lat": 31.23, "lng": 121.47, "label": "上海" }`                                        | 地图视图读取它                                                                                                                                                                                                                                                                                                                     |

`attachment` 与 `location` 不能由默认规则推断，只在 `_base_fields` 里有记录时生效；`file` 可通过 `_base_fields` 指定，也可按第 10.2 节的列名规则自动推断。

富媒体 `attachment` 单元格在可写与只读会话中使用同一展示路径（只读模式不再回退为纯文件名）：

- **格内缩略图与视频抽帧缓存**：`image/*` 使用 `sdk.files.url(id)` 加载并响应 `fileaccesschange` 续期；`video/*` 通过共享的 `videoFrameCache`（LRU 上限 48、视口 `IntersectionObserver` 200px 懒入队、桌面 3 / 手机 2 并发上限、离屏 `<video crossOrigin="anonymous">` 在 `0.1s` 截取最高 320px JPEG `blob:` `<img>` 后立即释放解码器、挂载消费期间引用计数保活、5000ms 超时或解码失败降级为可点击视频占位卡、收到 `fileaccesschange` 清理失败项）呈现首帧、居中播放角标与时长；`audio/*` 与普通文件以芯片呈现。`compact` 行高显示 `28×28` 缩略图与 `+N`；非紧凑行高按列宽与行高自适应排布（桌面右侧轨显示 `+` / `+N`，手机窄列单图叠加右上角 `+N`）；可写空单元格常显虚线 `+` 按钮。
- **跨视图封面规则**：画廊与看板通过 `pickCoverAttachmentIndex` 选取第一个可预览的 `image/*` 或 `video/*` 作封面（跳过排在前面的 `audio/*` 与普通文件）；仅含音频时回退为音频占位卡。画廊三态（桌面可写、手机可写、只读）点击封面以及看板点击独立封面预览按钮均可直接打开 Lightbox。
- **Lightbox 预览、只读下载与移除撤销**：点击表格（含只读）、`RowDetails`、画廊或看板中的媒体缩略图可打开 Lightbox（桌面居中暗色模态，支持 `Esc` / `ArrowLeft` / `ArrowRight`；手机全屏避让安全区）。视频由 `ResilientVideo` 播放：`fileaccesschange` 仅更新最新前缀与 `accessExpiresAt`、不热替换正在播放的 `<video>.src`，并在 `seeking` 预判过期、`error` 续期重载与 `1200ms` 未缓冲卡顿看门狗三层恢复播放。下载统一调用 `sdk.ui.downloadAttachment`（只读与可写会话均可用，不触发沙箱 iframe 导航）；移除按钮仅在可写会话可见，通过 `db.updateRow` 即时移除单元格 JSON 引用（**不删除** `.bottega/files/<id>` 磁盘文件）并弹出 5 秒「撤销」条。
- **第 1 期边界**：浏览器/手机手动上传 `files.put` 仍保持 25 MiB 上限（Agent 侧 `bottega_base_attach_file` 为 50 MiB，三端播放与下载支持 50 MiB 以内已入库媒体）；50 MiB 客户端流式上传、格内拖放与粘贴上传、格内附件排序、视图级 `mediaAspect` 画幅设置及基于 `orderColumn` 的手动行拖拽排序属于第 2 期规划，当前版本尚未上线。

新建表需提供表名和用途说明。Base 的默认表有自增 `id`、`status`、`image` 和 `created_at`。
CSV 的第一行是列名。Base 使用带双引号的文本、未加双引号的整数和小数、SQLite 十六进制字面量和空字段来区分存储类型。例如 `42` 是整数，`"42"` 是文本，`42.0` 是小数，`X'0102FF'` 是二进制值。Base 在导出的每一页和下载前核对表版本，版本变化时中止并提示重试。回导已有表时，由 SQLite 重算生成列。`insertBatch` 在同一事务里核对触发器执行后的主键，发现无效主键时回滚整批。导入新表把建表和插入放在同一个迁移事务。

导入的 CSV 文件不能超过 2 MiB（2,097,152 字节，界面显示为 2 MB）。Base 在读取和解析文件之前检查大小，超过时提示用户把文件拆小后逐个导入，不创建表，也不写迁移文件。这个上限按最坏情况确定：一个全是一位数字的 2 MiB 文件会生成 33 MiB 的 SQL 和 41 MiB 的请求，写入耗时约 2 秒，低于第 4.3 节的 40 MiB 请求上限、100 MiB 的传输上限和 `exec` 的 10 秒时限。普通内容的 2 MiB 文件约 25,000 行，请求约 4 MiB。
表格支持多选后在一次写入里删除，按住 Shift 可以追加排序列。列统计从 SQLite 读取当前视图筛选后的数据。

表格的数字列默认在列底显示总和。点击列底可以预览并选择统计方式，或清除该列的统计。所有列都可以统计空值、非空值和不重复值。数字列还支持平均值、中位数、最小值、最大值、极差和总体标准差。统计涵盖当前筛选命中的全部记录。空值和空字符串不参与非空计数，数字计算忽略非数字值。没有数字时，总和为零，其他数字统计显示「–」。

有写入权限时，Base 将选择保存在当前视图。显式清除以 `null` 保存。只读会话也可以切换统计方式，选择仅在本次会话生效。

Base 要求表有主键才能编辑行或修改表结构。没有主键的表以只读方式显示，服务端会在执行 Base 的迁移前检查目标表。

### 10.6 查询规则

`db.query` 每次最多返回 500 行。所以排序、筛选和汇总由数据库执行，不在页面里对已加载的行做。

- 视图配置里的 `sort` 翻译成 `ORDER BY`，`filter` 翻译成 `WHERE`。值全部用参数绑定。表名和列名用双引号转义（把名称里的 `"` 写成 `""`）。
- 没有指定排序时，按主键排序，保证分页稳定。

| 视图       | 加载方式                                                                   |
| ---------- | -------------------------------------------------------------------------- |
| 表格、列表 | 每页 100 行，滚动时加载下一页                                              |
| 画廊       | 每页 50 行                                                                 |
| 看板       | 分组每页 50 个。每组独立滚动，每次加载 50 张卡片，只渲染可见范围附近的卡片 |
| 图表       | 一条 `GROUP BY` 查询返回汇总的结果。不加载明细行。最多显示 500 个分组      |
| 地图       | 最多加载 1000 个位置。超出时提示用户增加筛选条件                           |

总行数：没有筛选时取 `db.tables()` 的 `rowCount`；有筛选时用 `count(*)` 查询。

看板按单选列分组时，空值和已删除选项的记录归入「未分配」。分组计数与卡片查询使用同一套 SQLite 比较规则。新建卡片会带入所在组的值。分组改名和换色只更新选项的展示信息，记录保留原来的值。没有分组列时，可以选用已有列，也可以在一次迁移中添加单选列并应用到该视图。

数据变化（`db.subscribe`）时，Base 重新查询当前显示的范围。重新查询不改变滚动位置，不打断正在编辑的单元格。

### 10.7 M3 移植验证

- 固定提交 `456904c3333b35697fb370598fbef926ccea987c` 的原始 `base-core`、`base-ui`（排除测试和云同步）在本工作区运行检查。TypeScript 报告 410 项，主要是旧包路径、上下文推断和可选属性。Lint 报告 78 项错误、10 项警告，主要是 React 组件和 effect、原生提示和旧 lint 抑制。保留共用规则，修正移植保留下来的组件。
- 在与 App 相同的 iframe 沙箱里，Chromium 拦截了没有 `worker-src blob:` 的 worker。允许内置 App 读取 Blob 包装脚本并运行经典 worker 后，MapLibre 成功加载 OpenFreeMap 风格和 PBF 瓦片，实际请求无 Referer 并返回 HTTP 200。策略见第 7 节。
- `base: "./"` 构建的静态 App 在聊天第三栏、整页和独立窗口都使用签名地址启动。自动化验收在三处检查了 CSS 计算样式和按需加载的图表，表格首屏未请求图表和地图脚本。

## 11. App 使用 AI

App 使用 AI 有两种方式。它们解决不同的问题，不能互相代替。

|                | AI 调用（`ai.call`）               | Agent 任务（`agent.run`）              |
| -------------- | ---------------------------------- | -------------------------------------- |
| 用途           | 分析、分类、摘要、从文字里提取字段 | 需要改文件、批量改数据、运行命令的工作 |
| 工具           | 全部关闭                           | 按对话的权限模式                       |
| 审批           | 不需要                             | 需要。用户在对话里审批                 |
| 返回           | 符合输出结构的结果                 | 对话的 ID。结果在对话里                |
| 提示词         | 写在清单里。App 的代码只传字段的值 | App 的代码给出                         |
| 用户看到的记录 | App 的调用记录                     | 一个对话                               |

### 11.1 AI 调用

清单的 `ai.functions` 的每一项：

| 字段          | 必填 | 规则                                                                                |
| ------------- | ---- | ----------------------------------------------------------------------------------- |
| `name`        | 是   | `^[a-z][a-z0-9_]{0,39}$`。在一个 App 里唯一                                         |
| `description` | 是   | 一句话。显示在 App 的设置里                                                         |
| `prompt`      | 是   | 提示词模板，最多 4000 个字符。`{{字段名}}` 被替换为输入的值。对象和数组按 JSON 写入 |
| `input`       | 是   | 输入的 JSON Schema。`type` 必须是 `object`                                          |
| `output`      | 是   | 输出的 JSON Schema。`type` 必须是 `object`                                          |
| `access`      | 否   | `none`（默认）或 `read-project`。后者允许 agent 只读地查看项目文件夹，不能写入      |

发布时校验输入和输出的 JSON Schema，包括嵌套字段，只接受同步 Schema。默认使用 2020-12，也支持显式声明的 draft-07。

提示词写在清单里的原因：App 向 agent 发送什么内容是可以审查的；App 的代码不能拼出任意的提示词来消耗用户的额度。

`apps.aiCall` 的步骤：

1. 在当前来源清单里查找函数，未声明时返回 `permission_denied`。
2. 按 `input` 校验输入。不符合返回 `invalid_request`。App 检查使用同样的输入校验。
3. 按输入的字段名替换模板，包括中文和连字符。替换后超过 100 KB 返回 `too_large`。
4. 按第 11.3 节确定 agent 和模型。没有可用的返回 `agent_unavailable`。
5. 通过该 provider 的文本生成通道执行，传入提示词和 `output`。工具全部关闭。`access` 为 `read-project` 时使用该通道的只读调查模式；provider 不支持时返回 `agent_unavailable`。
6. 按 `output` 校验结果。不符合返回 `schema_mismatch`。
7. 写入调用记录，返回 `{ result }`。

限制：一次调用最长 120 秒，超时返回 `agent_timeout`。一个 App 同时最多 2 个调用，超出的排队。

Codex 调用前会核对并关闭已启用的 MCP 服务。无法核对时返回 `agent_unavailable`。

调用记录：服务端为每个 App 保留最近 50 次调用，包含函数名、时间、耗时、状态、agent 和模型。不保存输入和输出的内容。记录只供宿主查询，设置页仅展示模型与项目访问选项。

实现方式：T3 的每个 provider 已经有文本生成通道（`<repo>/packages/provider-core/src/server/textGeneration.ts`），用于对话标题、提交信息等六种固定的操作。它内部的执行器接受任意的提示词和输出结构（`textGenerationOperations.ts` 的 `Runner`）。Bottega 增加第七种操作 `generateStructured`，直接把提示词和输出结构交给执行器。用 `fromRunner` 构建的 provider 自动得到它。这是对继承文件的修改，范围限于这一个接口和 `fromRunner` 里的一个方法。

当前 Codex 和 Claude 支持 App 结构化生成所需的精确模型核验和发送前检查。其他驱动接入两项检查后才能开放。

### 11.2 Agent 任务

`apps.agentRun` 的步骤：

1. 读取 App 的清单，得到 `permissionMode`。
2. 在该项目里创建一个对话。标题是 `title`，或 `<App 名>: <prompt 的前 40 个字符>`。对话带标记 `origin: { kind: "app", appId }`。
3. 优先使用当前来源的显式选择。自动模式沿用新对话的项目、主机和额度备用规则。各阶段都排除独立文本 API、ACP 和项目禁用的账号。
4. 发送 `prompt`，立即返回 `{ threadId }`。不等待这一轮结束。
5. 客户端在 App 旁边打开这个对话。用户在对话里查看过程并审批。
6. 这一轮结束时，宿主向 App 发送 `agentdone` 事件。App 用 `db.subscribe` 得到数据的变化。

限制：一个 App 同时最多有 2 个由它发起、最新一轮还没有结束（排队、启动、运行、等待审批或输入）的对话；超出时 `apps.agentRun` 返回 `agent_unavailable`，其中一个结束或失败后可以再次发起。

带 `origin.kind = "app"` 的对话默认折叠在侧栏中对应主机的 App 下面。

### 11.3 App 的 AI 设置与执行

宿主按项目和来源保存一份 `aiModelSelection`，同时供结构化调用和工具任务使用。空值表示自动。显式选择固定 Agent 实例、模型和有效选项。自动结构化调用优先全局文本选择。遇到独立 API 时只从当前项目可用的 Agent 选择，调用前在沙箱外显示实际账号和模型。自动任务继承新对话的默认和额度备用规则。ACP 和独立文本 API 均不可选。

- 主机用 `apps.resolveAiSelections({ref, version})` 查询清单所需的目标和选项。返回给页面的只有每个函数的不透明配置版本。桥在可见提示渲染后绑定 `expectedSelection`，排队时固定版本。调用前再次核验文档、许可、账号和精确模型。安装版仅接受用户触发的清单函数，禁止启动对话。
- `ai.call` 成功返回 `{result}`。停发时正常返回 `{status}`，状态包括 `selection_changed`、`agent_unavailable`、`stale_snapshot`、`stale_grant` 和 `permission_denied`。不自动重试，不写入失败缓存。
- 版本化来源键为 `["v2","project",projectId,appId]` 或 `["v2","installedProject",projectId,appId,ownerSource,installationId,bindingId]`。设置、任务来源、队列、缓存和最多 50 条不含正文的调用记录按此隔离。旧键、旧记录及没有来源键的任务只归自建来源。解除关联时清除该关联的设置和记录。
- 选择器复用输入框组件。只有驱动能执行的模型选项才显示，托管 Codex 不提供速度。用户的 App 设置不会改动全局或项目的默认模型。

## 12. Skill 注入

### 12.1 Skill 的文件

内置 skill 在 `<repo>/apps/server/skills/<skillId>/`：

```
create-app/
  SKILL.md            正文。发送时注入
  reference/          详细资料。Agent 按需读取
    sdk.md
    ui.md
    examples/
```

对话 `+` 提供以下内置 skill。

| `skillId`        | `+` 菜单里的名称 | 用途                                                     |
| ---------------- | ---------------- | -------------------------------------------------------- |
| `create-app`     | 创建 App         | 新建或修改 App                                           |
| `use-base`       | 用 Base 记录     | 把数据写入项目数据库，并创建合适的视图                   |
| `design-options` | 先出设计方案     | 用 Open Artifact 的 Design 类型出多个方案                |
| `ui-review`      | 评审 UI          | 驱动 Browser/Device 面板采集真实截图并生成交互式 UI 旅程 |

其余七种制品的标签以 `open-artifact-create-<type>` 保存选择。服务端使用同一份 `open-artifact-create/SKILL.md` 正文，将该选择映射为 `open-artifact://type/<type>`，让 agent 先读取对应说明。打开菜单或插入标签时只修改草稿，发送后才会请求创建。

八种制品的菜单入口均使用 `open-artifact-create-<type>` 隐藏键，Design 也适用。隐藏入口后，保存的标签仍能恢复，已有卡片仍按原权限打开。

### 12.2 上下文记录

在 `<repo>/packages/contracts/src/composerContext.ts` 的记录联合类型里增加一种：

```ts
const BottegaSkillContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("bottega-skill"),
  skillId: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  target: Schema.optional(
    Schema.Struct({
      appId: AppId,
      environmentId: Schema.optionalKey(EnvironmentId),
      projectId: Schema.optionalKey(ProjectId),
    }),
  ),
});
```

T3 已有的 `skill` 类型是对 provider 自己的 skill 的引用，不携带内容。两者不同，不要复用。

发送给 provider 时（`<repo>/packages/shared/src/composerContextReferences.ts` 的 `projectComposerContextForProvider`），这条记录在 `<bottega_context>` 区块里输出为：

```xml
<context kind="bottega-skill" id="ctx_1" skill="create-app" path="/abs/path/to/skills/create-app">
...SKILL.md 的正文...
</context>
```

规则：

- 正文由服务端在发送时读取。客户端发送 `skillId`，编辑 App 时附上 `appId`、`environmentId` 和 `projectId`。
- 正文上限 16 KB。
- 仅当 `target.environmentId` 和 `target.projectId` 都与接收对话匹配时，服务端才在正文前加一行 "You are changing the existing App `<appId>` at `<path>`."。缺少范围的旧标签在对话里保留显示。
- 同一条消息里的有效 App 编辑标签优先于通用的 `create-app` 标签。
- Web 保存排队消息时，保留仍由正文引用、且对当前项目有效的原始标签记录。手机的「创建 App」只把对当前项目有效的标签算作已有选择。

### 12.3 重新注入

| 情况                               | 行为                                                      |
| ---------------------------------- | --------------------------------------------------------- |
| 对话的第一条消息带有该记录         | 注入                                                      |
| 同一对话的后续消息                 | 不重复注入                                                |
| 对话切换了 provider 后的第一条消息 | 重新注入该对话用过的 skill                                |
| 用户从 App 的"编辑"入口新开对话    | 输入框里带有当前主机、项目和 App 的 `create-app` 编辑标签 |

结构化上下文记录保存选择。切换 provider 后，服务端从已有 provider 完成回执且仍保留的轮次读取 skill。App 和 Base 分别采用各自最后一条有效消息的选择。制品制作采用本条消息里选中的类型。没有选择时，恢复最近一条选过制品类型的有效消息里的所有制品标签。同一轮的追加消息也按消息顺序处理。如果恢复操作成功重发了此前未送达的请求，采用实际送达的原标签。历史用户消息原文继续交给接续流程。首轮被拒收时，下一条普通消息继续携带 skill。`/compact` 和原生 `/goal` 命令保持原文。普通提示词里的 `/goal` 可以携带 skill。

## 13. Open Artifact 适配

### 13.1 进程

- 服务端启动时以子进程运行 Open Artifact 的 daemon。数据在当前 Bottega 数据目录下的 `open-artifact/`，默认是 `~/.bottega/open-artifact`。daemon 通过父进程的管道检测退出并释放锁，重启时继续使用同一数据目录。
- 版本固定在 `<repo>/apps/server/package.json`。
- `@openartifactsai/cli` 使用 Apache-2.0 许可。Bottega 分发它的修改版，补丁在 `<repo>/patches/@openartifactsai__cli@0.36.0.patch`。修改的上游文件在开头带有修改声明，许可文本和 NOTICE 收录在 `third-party-licenses.json`。升级这个包时，必须基于新版本的 vendor 文件重新制作补丁，并保留修改声明。
- daemon 注册八种随包类型，并通过 `OPEN_ARTIFACTS_EDITOR_ADDRESSES=ports` 让各类型服务只监听回环端口地址。daemon 通过 `OPEN_ARTIFACT_DOWNLOADS=browser` 让已配对的用户按权限编辑并在当前设备保存导出文件，并开启手绘批注标记（`wake.comment.marks`、`_api/comments/asset` 本地图片与 `#n` 编号）。服务端硬禁用匿名使用统计（`OPEN_ARTIFACTS_STATISTICS=off`、配置默认关闭与服务端阻断），关闭局域网分享、访客会话、运行时自更新、更新日志外发请求和云同步，并暂不开放未决策的上游新增能力（模板市场与自定义类型安装、AI 媒体生成、文档 Send-to 外部发送、远程所有者 HTTPS 访问、`open-artifacts://` 应用链接、Ask 图片附件、作品库文件夹、版本历史工具动作、默认设计系统切换、运行时策略/重启接口、页面模型采样、页面连接器代理、成员提及、评论指派、Data 连接器分享与共享草稿、Slides 独立窗口放映）。

### 13.2 适配器

文件：`<repo>/apps/server/src/openArtifact/Adapter.ts`。它通过 WebSocket 连接 daemon 的 `/__harness`，使用 JSON-RPC 2.0。

| 方向            | 方法                                | 适配器的行为                                                                             |
| --------------- | ----------------------------------- | ---------------------------------------------------------------------------------------- |
| 适配器 → daemon | `hello`                             | 声明 harness 名称 `bottega`                                                              |
| 适配器 → daemon | `session.attach` / `session.detach` | 对话开始和结束时调用。会话 id 用对话 id                                                  |
| 适配器 → daemon | `tools.list` / `tools.call`         | 把 Open Artifact 的工具转成 MCP 工具，放入 `open-artifact` 工具集                        |
| daemon → 适配器 | `host.open`                         | 在该对话的浏览器面板里打开给出的地址                                                     |
| daemon → 适配器 | `wake.deliver`                      | 把本人反馈送入制品所属对话，把后台任务结果送入发起对话。空闲时开始新的一轮，运行中时排队 |

适配器在 daemon 数据目录的 `harnesses/` 里写入 `bottega.json`，并用 daemon 的本地令牌完成握手。MCP 工具以 `bottega_open_artifact`、`bottega_open_artifact_data` 和 `bottega_open_artifact_comments` 注册。工具使用调用它的对话的工作目录。独立 Git 工作树中的对话在该工作树内生成设计和读取上传素材。位于 `<baseDir>/space-artifacts/` 下且无主的个人 Space 草稿 Design System 允许受管工作区对话只读访问（`Artifact.read`、`ArtifactData` 只读动作与 `systemSource`），禁止写入、删除及符号链接越界读取。`openArtifacts.create` 支持可选 `folderId` 与 `designSystemId`，在未显式指定且未选择 `style: "none"` 或 `designSystemId: null` 时，为 `design` / `slides` 自动按目标项目工作区权限解析文件夹继承的默认 Design System。

`host.open` 向受管 daemon 核对制品的 ID、所有者对话和实际类型，再把 ID 和类型保存到卡片。早期卡片可以在重新核对归属后打开。侧边对话的卡片通过 `preview.open` 同时提供卡片所在对话和父面板对话，父面板持有预览，评论回到原对话。

发送反馈、从 Sheets 导入 Excel 以及刷新 Sheets 关联数据表需要 `preview:operate` 和 `orchestration:operate`。画面流确认当前卡片、Shell、直接挂载的编辑器、类型服务的回环来源和编辑器 owner 身份。Sheets 在读取上传内容、保存文件或发起刷新排队前完成权限检查。

daemon 在确认发送前保存回执。主待发送目录不可写时，daemon 使用自己的备用目录。两个目录按对话和提交顺序补发。归档暂停该对话的投递，取消归档后继续。对话接受反馈或已删除时移除回执。重试沿用同一标识。

### 13.3 显示

- 主机本机的桌面端：浏览器面板直接显示。
- 远端的桌面端使用已启用的预览隧道在本地渲染。隧道关闭时使用画面流。
- Windows 桌面连接本机的第二个 WSL 环境时，受管制品使用带发送权限检查的画面流。
- 手机端打开 Open Artifact（包括消息中的制品卡片、输入框上方 `x tab open` 入口、悬浮浏览器标签条以及第三栏/紧凑模式 Inspector 的浏览器入口）时，优先使用「在本设备打开」（`LocalPreview` 预览隧道）直接加载制品；服务端支持 `previewArtifactResolve` 能力时通过 `preview.resolveArtifact` 解析回环地址并附着对话，不启动服务端浏览器标签页，旧版服务端回退到 `preview.open` 提取回环地址。侧栏内嵌套的对话点击制品时以全屏打开，返回不丢失原对话；多标签时本机预览页菜单提供标签切换和按需切换「在串流浏览器中打开」，遇到设备不支持隧道或主机隧道不可用时自动并可手动切回画面流。预览隧道关闭或缺少隧道权限时直接回退到画面流。
- 手机最多保留两个最近使用的制品和一个电脑预加载的制品，按环境、会话、服务地址和内容版本隔离。紧凑布局的 `RecentArtifactHost` 保留全屏预览和工具栏，隐藏时暂停自动切换串流。Android 隐藏编辑器时释放共享代理，iOS 保留原位的 WKWebView 并暂停媒体。重新打开时，如果 React 未赶上下一个刷新周期，`ArtifactSurface` 可提前显示当前路由下仍挂载的同一版本。此时拦截触摸，等 React 提交后恢复交互。首帧后再更新最近记录。内存紧张时释放闲置页面。普通网页只保留分栏切换所需的短暂宽限期。
- 桌面和 Web 在聊天中通过 `fromDesktop` 标记打开请求。Space 通过 `openArtifacts.activate` 登记当前可见的标签，切回已打开的制品时复用现有预览。主机仅在成功后发布资料库变更，并在当前进程记住最后一次桌面打开。具有预览和终端操作权限的客户端从 `openArtifacts.list` 的 `mobilePreview` 取得回环地址和仍在列表中的桌面打开记录。`contentAt` 独立于封面、打开时间和缩略图签名。
- 手机回到前台后，在 Wi-Fi 或以太网上预加载桌面最近使用的一个制品，并为另外最多五个制品准备首屏预览和静态资源。托管 Shell 的 `bottegaPreload` 请求不更新 `openedAt`，不创建预览标签。真正打开时照常向主机登记。后台同步不得中断正在编辑的页面。
- 服务端声明 `previewTunnelMux` 能力并提供 `/api/preview/tunnel/mux` 复用二进制帧通道（单条持久 WebSocket 承载多端口多路 TCP 流、原始 deflate 双向压缩、每流接收窗口流控），旧版服务端自动回退到逐连接 `/api/preview/tunnel`。手机端原生层与桌面端 `LoopbackTunnel` 均接入该复用通道，提供环境级票据缓存、连接预热、路由切换/环境移除时立即失效并断开旧复用连接，以及按 `(environmentId, path)` 索引的跨端口磁盘缓存（缓存不可变的 `/_open-artifacts/.../assets/*` 静态包与内容哈希衍生包）；桌面端在远端端口通过 `MUX_OPEN_FLAG_ARTIFACT_SERVICE` 校验后还优先直供本机打包的同哈希静态包，并在 macOS 上先用进程内 `libproc` 校验本应用回环套接字再回退 `lsof`。Open Artifact 守护进程在受管模式下对已打开或热服务页面直接内联完整 `ShellBoot`、`artifacts.open` 一并返回摘要、`listArtifacts` 异步预热最近使用的服务型类型，受管类型服务空闲回收放宽至 120 分钟（且 `/__open-artifacts/health` 探针不重置空闲计时）。
- Web 端使用画面流。
- 本人反馈优先使用上游请求的 `userText` 和 `selectionSnapshot`。聊天显示和复制保留原话的换行和首行缩进。服务端把完整输入交给 agent，并在 `context.artifactFeedback` 保存发送时的标题、选区和原卡片引用。排队期间可取消反馈并从画布重新发送。后台任务结果显示「Sent by Bottega」。

## 14. 命名与标记

| 项目                  | 规则                                                                    |
| --------------------- | ----------------------------------------------------------------------- |
| 新增的服务端目录      | `bottega/`、`projectDb/`、`apps/`、`openArtifact/`、`skills/`           |
| 新增的 contracts 文件 | `bottega.ts`（及由其导出的 `bottegaProjectMove.ts` 等模块）             |
| 新增的 Web 目录       | `apps/web/src/bottega/`、`apps/web/src/bottega/apps/`                   |
| 官网                  | `apps/website/`                                                         |
| 完整的仓库规则        | 见根目录 `AGENTS.md` 的 Bottega 一节                                    |
| 对上游文件的修改      | 每处修改的上方加注释 `// bottega:` 加一句原因。便于从上游挑选提交时定位 |
| 功能隐藏              | 用一个编译期常量集合 `BOTTEGA_HIDDEN_FEATURES`，不删除上游代码          |

### 画板附件

网页、桌面、iOS 和 Android 共用画板编辑器。草稿使用 PNG 的私有块 `bsKT` 保存可编辑内容。主机接收画板后保留两份表示，消息和 agent 读取普通 PNG，已保存的图片附件带有 `editableSketch: true`。编辑排队消息时，客户端给 `assets.createUrl` 的 attachment 资源传入 `editableSketch: true`，签名链接只用于读取可编辑版本。两份文件随同一个附件清理。

## 15. 统一原位行动卡片（In-Place Action Cards）

文件：`<repo>/packages/contracts/src/bottegaActionCards.ts`、`<repo>/packages/shared/src/bottega/actionLinks.ts`、`<repo>/apps/server/src/bottega/actions/`。

### 15.1 注册与作用域

- 内置 Deferred MCP 工具 `bottega_register_actions`（仅限当前环境主会话 Agent 可见，对外客户端与子 Agent 隐藏，以调用方身份校验目标线程与项目可读性）把最多 10 条动作注册进主库 `bottega_actions`（迁移 `008_ActionRegistry.ts`），返回规范锚点 `http://bottega.localhost/action/<actionId>`（Chat 兼容短别名 `bottega-action://<actionId>`）。
- 同一 `(source_thread_id, source_run_id, declared_key)` 重复注册时幂等复用原 `actionId` 并刷新载荷与 SHA-256 `payload_digest`。
- `launch_thread` 注册契约禁止 Agent 指定 `runtimeMode`，服务端默认权限上限为 `auto-accept-edits`（并受组织托管上限约束）。

### 15.2 实时视图、执行权威与防 TOCTOU

- WebSocket RPC：`bottega.actions.listForScope`（需要 `orchestration:read`）、`bottega.actions.subscribe`（按线程或制品作用域推送 `snapshot` / `upsert` / `removed`）、`bottega.actions.execute`（需要 `orchestration:operate`）。
- 服务端实时解析目标状态并权威计算 `requiresPreview`：`launch_thread`、硬失效降级、目标线程实时权限为 `auto` 或 `full-access`、或 `declared_side_fx === "external"` 时必须为 `true`；仅 `open_target` 为只读导航。
- `execute` 仅接受人类客户端（`caller.kind === "human_client"` 且具备线程操作权限）；`direct` 与 `preview_confirmed` 均在原子抢占 SQL 中强校验 `payloadDigest`，不一致返回 `PAYLOAD_DIGEST_MISMATCH` 及最新视图。
- 发送类动作（`send_to_thread`、`followup_prompt`）在编排命令锁下注入 `DispatchModeLimit`：`direct` 上限锁定为 `auto-accept-edits`，`preview_confirmed` 绑定人类在 H1 审阅时的 `expectedTargetRuntimeMode`。若命令锁下实际生效权限（含被接管运行中的高权限回合）高于上限，服务端撤销本次抢占并返回 `PREVIEW_REQUIRED` 与最新目标元数据。
- 硬失效的 `send_to_thread` 仅在人类通过 H1 显式确认并传 `fallbackLaunch: true` 时降级到原目标 `fallbackProjectId` 新建线程，且弹窗重置为服务端安全默认权限与模型。

### 15.3 幂等、重放、中断恢复与生命周期

- `bottega_action_executions` 以 `(action_id, client_request_id)` 唯一键保证重试幂等；同一动作并发抢占返回 `ALREADY_EXECUTING`；已完成的状态变更动作不重复执行（仅 `open_target` 可重复打开，且硬失效目标一律拒绝）。
- 派发命令使用本次执行记录生成的 `CommandId`（`act:<executionId>`，在 `(action_id, client_request_id)` 原子抢占事务内持久化）；整个抢占后区间运行在 `Effect.uninterruptibleMask` 保护之下，无论中断、服务重启还是重试前遇到孤儿 `executing` 抢占，均结合 `orchestration_v2_command_receipts` 对账（并用 `orchestration_v2_projection_messages.message_id` 还原 steer 对应的 `run_id`）：已接受回执补记 `done` 且不重复派发，确认未接受则释放抢占，查询结果不确定时保持锁定以防重复派发。
- 源线程删除（`thread.deleted`）与检查点/原生回滚（`run.updated` 且 `status = "rolled_back"`）在公共投影事务内原子作废对应动作，提交后广播 `removed` 且禁止在途完成回调回写已作废记录；`ProjectionMaintenance` 在受 `stillDeleted` 保护的清理与离线清扫中物理删除 `bottega_actions` 与 `bottega_action_executions`，不留存正文和标题。
- 订阅流同步响应目标线程权限/模型/上下文用量（`provider-thread.updated`）/归档/删除事件、项目迁移围栏（`ProjectMoveFence` 变更与取消）以及动作 `expiresAt` 到期刷新。

## 16. 划词追问（Inline Questions）

文件：`<repo>/packages/contracts/src/bottegaInlineQuestions.ts`（经 `bottega.ts` 导出）、`<repo>/apps/server/src/persistence/bottega/014_InlineQuestions.ts`、`<repo>/apps/server/src/bottega/inlineQuestions/`、`<repo>/apps/server/src/mcp/toolkits/inlineQuestions/`、`<repo>/apps/web/src/bottega/inlineQuestions/`。

### 16.1 持久化、隐藏分支排除与只读隔离

- 持久化表由主机独立迁移 `014_InlineQuestions.ts` 创建：`bottega_inline_questions`、`bottega_inline_question_entries`、`bottega_inline_question_thread_cursors`，迁移末尾调用 `recreateMessageSearchTriggers` 刷新 FTS5 触发器。不改动上游 `Migrations/`。
- `OrchestrationV2AppThreadLineage` 新增可选 `inlineQuestion?: boolean` 标记；`isListedThreadLineage`、`ProjectionStore`（会话列表与 awareness 查询）、`ThreadManagementService`（含 `includeSubagents`）、`messageSearchIndex`、`CheckpointCaptureService` 与 `CheckpointRestoreSafety` 统一排除 `lineage.inlineQuestion === true` 的临时线程，确保追问零暴露于侧边栏、最近会话、侧聊列表、全局搜索、未读统计与主工作区 Checkpoint。
- 驱动只读准入由 `driverReadiness.ts` 集中门控：第 1 期开放 Codex（`reasoningEffort: "low"`）、Claude（独立单工具白名单 `CLAUDE_INLINE_QUESTION_T3_MCP_ALLOWED_TOOLS`）与 Antigravity（`thought_level: "low"`，经 `isAntigravityTextGenerationAvailable` 门控空 `hooks.json`/`mcp_config.json`，`antigravityPermissionDisposition` 在双层只读策略下仅放行 `bottega_inline_question_history`，回收后调用 `removeAntigravitySessionFiles`）。未通过准入的驱动与已打开侧聊内（`lineage.sideChat === true`）自动隐藏「追问」，保留「引用 / 在侧聊中提问」。
- 每条追问由 `ProviderSessionManager` 按 `entryId` 独立签发绑定 `McpInlineQuestionScope`（清空通用能力、置空第三方 MCP 并填充 `disabledAgentMcpServers`）的短期凭证；`McpHttpServer`（`layerDeferredListing` 优先于 `deferred-proxy` 直接仅列出白名单工具）与 `McpToolAccess.readsInlineQuestionHistory` 硬性限制仅可调用只读冻结历史工具 `bottega_inline_question_history`（`search` / `turns` / `item`）；结束、失败或取消时由 `detach({ providerSessionId, threadId, revokeMcpCredential: true })` 确定性撤销凭证。

### 16.2 发送时双边界冻结、独立队列与动态路径

- `inlineQuestion.ask` 按首问（`kind: "first"`）与续问（`kind: "follow_up"`，必填 `visiblePriorEntryIds`）区分；`anchor.text` 使用 `NonBlankString` 保留首尾空白，与原始 Markdown 偏移 `sourceRawTextEndOffset` / `activeStream` 严格分离。
- `InlineQuestionSnapshot` 通过 `ProjectionStore.getThreadSnapshot` 单事务原子读取投影与序号并核对 `(eventLogId, appliedSequence)`：在途推进时仅基于不晚于目标版本且 `>= prunedThroughSequence` 的完整基准快照或未裁剪日志回放，普通 Fork 对话补回分叉前父对话继承历史（不含分叉后父对话新增）；无法确认历史完整时返回 `snapshot_unrecoverable` 供客户端提供「改为引用到主对话」。
- `InlineQuestionQueue` 按主线程隔离串行执行（`maxConcurrency = 1`，与 `Orchestrator` 锁解耦）。`InlineQuestionRunner` 出队时动态决策 `first_turn_direct`、严格锁点 `native_fork`（仅 Codex 具备显式非空 `lastTurnId` 且 `rollbackTurnCount === 0`，或 Claude 具备显式非合成消息 UUID 时启用，绝不回退尾部 fork）或两阶段 64,000-byte 预算 `portable_context`；首版不跨条目复用隐藏分支。

### 16.3 WS RPC、流式续传、跨端同步与重启恢复

- 11 个 WS RPC 方法（读权限 `orchestration:read`：`getDriverReadiness`、`listSummary`、`getDetail`、`subscribe`；写权限 `orchestration:operate`：`ask`、`cancel`、`retry`、`markRead`、`setResolved`、`delete`、`promoteToSideChat`）归入 `"inlineQuestions"` 监控分组。
- `inlineQuestion.subscribe`（`stream: true`）基于服务进程级 UUID `streamVersion` 与每线程单调 `seq`（256 事件环形缓冲 + `PubSub`）推送 `question.updated`、`summary.updated`、`entry.status`、`entry.delta`（带 UTF-16 `textOffset` 幂等合并）、`question.deleted` 与 `resync_required`。服务重启导致 `streamVersion` 变更或缓冲溢出时首帧返回 `resync_required`，客户端重拉 `listSummary` 与已打开 `getDetail` 覆盖本地缓冲并从新 `(streamVersion, summarySeq)` 续传；服务启动时将遗留 `running`/`streaming` 条目收敛为 `failed(server_restarted)`（保留原冻结快照供重试）并将 `queued` 条目按 `queue_order` 重新入队。
- `promoteToSideChat` 固定从 `mainThreadId` 的 `latest_stable` 分叉标准可见 `sideChat: true` 线程，仅注入当前锚点原文摘录与历史问答。
- Web 客户端采用 Notion 极简边标（同段合并 `💬 N`）+ 方案 B 微对话舱浮层（智能上下翻转防遮盖、夹紧当前卡片视口、次级操作收纳进 `⋯` 分组菜单含原地二次确认删除）+ 左侧单列目录融合（单轮例外、`completedCount` 区分生成中与已读、固定 `11×10 px` 蓝气泡、`minPitch = 14 px` 不动点聚类、查看期锁定且吸收 `< 14 px` 新到达、中点夹紧 `0.00 px` 重叠热区）。

## 17. 外部安装包与官方白名单安装器（Installed External Apps）

文件：`<repo>/packages/contracts/src/bottegaInstalledApps.ts`、`<repo>/packages/shared/src/bottega/appInstallLinks.ts`、`<repo>/apps/server/src/persistence/bottega/016_InstalledApps.ts`、`<repo>/apps/server/src/bottega/installedApps/`、`<repo>/apps/web/src/bottega/apps/InstalledApp*.tsx`。

安装方式由主机登记的来源决定。独立数据集型沿用 X 的 `dataId`、Space 和浏览器能力。项目型只有一份安装，不创建数据集。仅在项目授权后才能打开项目页面。项目型的包体上限为 5 MiB，解压上限 16 MiB，最多 128 个文件、4 张业务表和 4 个无工具函数。脚本须可解析，禁止动态执行。安装不等于项目授权。解除和卸载保留项目文件与已写入的数据。

**项目型安装的当前边界**（2026-12-28）

- 主机迁移 `018_AppClientSurface` 和 `019_ProjectAppInstalls` 分别保存会话端和项目型安装。旧 X 的 `data_id` 仍为必填。项目型预览返回 `kind: "project"`，省略 `datasetLabel`，已安装版本通过 `projectInstall` 返回。`installedApps.list` 中的 `projectApps` 只在有符合条件的项目型安装时返回。
- `installedApps.changeProject` 支持 `install`、`prepare`、`confirm`、`unbind`、`rollback` 和 `uninstall`。需要桌面会话及项目和管理权限。`prepare` 只返回当前与新增范围、目标项目和五分钟内有效的一次性确认票据。断开原连接、切换版本、移动项目或改变授权后不能复用票据。
- `confirm` 的 `allow` 同意本次展示的申请，`view` 仅用于首次关联。首次 `decline` 不建立关联，升级时 `decline` 保留原范围。目录规则按路径段匹配，子目录例外优先。`view` 在升级和恢复后都不提示新增写入。关联只保存在主机库。
- `installedApps.openProject` 核对项目、安装、快照、关联及启用标记，检查项目表归属。返回 `canWrite` 和 `storage`（`memory` 或 `project`）。同名无主表、其他来源、结构不符或回收站冲突返回 `schema_incompatible`。项目库不可读返回 `data_unavailable`。探测不会创建项目库或补列。
- 声明端限制的资源必须同时有签名挂载和匹配原会话的 HTTP 认证，返回 `no-store`。签发连接断开或会话撤销后失效。桌面由宿主通过已认证的 WS 取得当前挂载专用的 `desktopChannel`，仅在匹配的 Electron 窗口、来源、路径与挂载上附加 `X-Bottega-App-Channel`。服务端同时检查原连接和会话。此字段不进入 URL、SDK、持久化或日志。浏览器使用同会话认证。缺少认证时停止加载。
- 桌面端可在「从链接安装」中粘贴「撰写」的 GitHub 版本链接。只有预发布包时须使用带版本号的链接。主机按 `zhuanxie` 登记的目录、操作和函数限制权限。用户选择项目并授权后才能打开正文。校对等操作在 App 内返回结果。

### 项目 App 文件

- `projectFiles` 声明可读目录和可选的可写目录。逐项校验后才折叠根范围 `.`。自建 App 用已发布项目和 App 标识，项目安装包用项目、安装和关联标识。内置 App、独立数据集、未授权或未发布的版本没有这条通道。文件能力启用严格脚本策略。
- 宿主调用 `apps.getProjectFileAccess` 和 `apps.setProjectFileAccess`，传入上述来源，修改时附上 `{snapshotId,activationId,grantRevision}` 和决定。许可只保存在主机。发布和恢复换启用标记，单独改变许可只换修订号。修改按当前版本比较，新增范围可单独拒绝。读取和写入都受当前设备、项目和来源限制。
- `apps.workspaceRead` 和 `apps.workspaceWrite` 由宿主附加来源与版本。支持目录分页、获取完整 UTF-8 文本及版本、按版本保存已有文本、分块读取文件和分块新建图片。冲突、撤权、超限、过期等返回业务状态。正文含 BOM 不超过 1 MiB。二进制上限 25 MiB，每次请求只传一块，原始块上限 192 KiB。项目安装包另受内置操作和目录上限约束。
- 工作区文件面板和 App 共用两条磁盘读取通道及同一真实路径写锁。上传只在受管目录暂存，完成时独占发布。App 只在用户操作时在清单声明且用户同意的范围内写入。项目文件没有自动备份，恢复 App 版本不会撤销文件修改。

- 页面用 `workspace.list({path,cursor?,limit?})`、`readText({path})`、`writeText({path,text,expectedRevision})`、`readBlob({path})` 和 `createBlob({path,blob})`。SDK 在消息通道两端分块，传输属于当前文档。宿主只投影 `context.workspace.{read,write,writeLimits,reason}`，变更用 `workspacepermissionschange`。单独的 `context.canWrite` 不授予文件权限。
- 摘要的 `hasProjectFiles` 供宿主在获取页面前检查权限。设备无读取权或关联失效时卸载。仅许可变化更新现有文档，启用标记变更时暂停旧桥，作者取回输入后手动重开。设置和确认只通过原生界面操作。检查器用独立合成工作区，不保留授权。

主机契约定义在 `packages/contracts/src/bottegaWorkspace.ts`，经 `bottega.ts` 导出。查询许可传 `ref`，修改传 `{ ref, version, decision }`，成功返回 `{ status: "ok", access }`。自建 App 的首次写入决定使用空的 `grantRevision`。安装包首次许可由 `installedApps` 的关联确认建立。主机迁移 020 将自建 App 的许可和启用记录分表保存，在已有安装关联上补充获批操作的上限。已关联的安装包没有已知写入上限时需要重新确认写入。

用户拒绝更大的写入范围后，主机单独保存用户确认过的限制和仍然生效的限制。`allow_writes` 恢复原来获批的范围。设置页在「未允许」中列出拒绝的目录和 `declinedWriteLimits`，只有明确选择允许列出的全部变更时才发送 `allow_all_writes`。切换只读状态不会扩大原有授权。

保存已有正文时，主机保留文件所有者、所属组和普通权限位。当前只在 Linux 和 macOS 上替换能够检查权限的普通文件。文件带有额外访问控制列表或无法保留原权限时，保存停止，原文件保持不变。

文件操作传 `{ref, version, request}`。页面不能指定身份或回答授权。读接口要求 `filesystem:read`，写接口还要求 `filesystem:write` 和可管理项目的会话。服务会再次确认授权与项目状态。

| RPC                   | `request.operation`                      | 参数与成功结果                                                                                                                                                                                              |
| --------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps.workspaceRead`  | `list`                                   | 传 `path` 和可选的 `cursor`、`limit`。默认检查 100 项，最多 200 项。返回直接子项 `entries` 和 `nextCursor`，即使空页也要读到游标为空                                                                        |
| `apps.workspaceRead`  | `readText`                               | 按 `path` 返回 `text`、`revision`、`size`、`mtimeMs` 和 `eol`。换行标记为 `lf`、`crlf`、`cr`、`none` 或只读的 `mixed`                                                                                       |
| `apps.workspaceWrite` | `writeText`                              | 传 `path`、`text`、`expectedRevision`。只更新已有文件，保留原有单个 BOM。在同一目录写完并同步临时文件，复核授权和文件身份后再替换原文件。按原始字节计算修订。相同目标按成功处理。返回新修订、大小和修改时间 |
| `apps.workspaceRead`  | `readBlob`、`readChunk`                  | 首次传 `path`，后续传上次返回的 `transferId` 和下一字节的 `offset`。返回 `data`、`size`、`mime`、`offset`、`transferId` 和 `done`。最后一块通过复核后才能交付                                               |
| `apps.workspaceWrite` | `createBlob`、`writeChunk`、`finishBlob` | 先传 `path`、`size`、`mime`，每块传 `transferId`、`offset`、Base64 的 `data`，按已确认偏移继续。最后传 `transferId` 和总长度对应的 `offset`，成功返回 `path` 和 `size`                                      |
| `apps.workspaceRead`  | `cancel`                                 | 两个方向都能用 `transferId` 取消本连接的传输，返回 `cancelled`                                                                                                                                              |

传输空闲 60 秒失效，每会话 2 个、主机 8 个。取消、断连、授权或版本改变时清理暂存。多块下载结束前再读取一次源文件核对完整摘要。新建图片时拒绝重名、跨文件系统发布和无法验证继承权限的目标。

### 项目 App 数据通道

- 自建页面沿用 SDK 的 `db.*`。宿主通过 `appDb.query`、`appDb.exec`、`appDb.transaction`、`appDb.updateRow`、`appDb.migrate`、`appDb.tables`、`appDb.setTableVisibility`、`appDb.getMetadata`、`appDb.previewRetentionPolicy`、`appDb.applyRetentionPolicy` 和 `appDb.subscribe` 发送 `{ document, request }`。服务端核对 `document` 的 `projectId`、`appId`、`snapshotId` 与签名挂载 `mount`，拒绝跨项目或已失效的请求。宿主 Base 保留管理接口。普通对话的 Base 工具只能读取专属表。调用方由服务端指定，页面自报的来源只作变更显示。
- 项目安装包经 `installedApps.records` 访问逻辑表。SDK 的 `db.records({table,operation,args})` 支持 `get`、`page`、`put` 和 `delete`。单条操作使用 `key`，写入还需 `expectedRevision`（插入为 null）和完整 `values`，删除需要当前修订。分页按键排序，`after` 为上一页最后一个可见键。返回 `storage` 和带 `key`、`revision`、`values` 的 `records`。只有首次获准插入时才在事务内创建表、登记 `owner_source` 和版本。查询和订阅不创建目录。草稿修订由宿主生成，更新或删除遇到 `conflict` 时保留本地输入，重新读取后再由用户决定。
- `installedApps.recordsSubscribe` 接收宿主提供的 `ref` 与逻辑表列表。空列表表示本包全部可见表。成功提交后只推送关联可见的逻辑名，回滚不通知。首次建表前就能订阅。授权、项目根及版本在每次返回数据前复核。
- `/apps/installed/$installationId` 接受宿主导航的 `environmentId` 与 `bindingId`，打开前从当前连接重取授权，缺少有效关联时停止执行。安装链接仍不能指定项目或关联。

### 17.1 安装链接与深层链接隔离

- 官网安装链接和 `<scheme>://apps/install/<packageId>[?version=<semver>]` 只传递包标识和可选版本号。
- 「从链接安装」也识别 `github.com/thinkingjimmy/bottega-x`、`github.com/thinkingjimmy/bottega-write`、仓库的 Releases 页面和 `/releases/tag/v<version>`。粘贴框把链接转换成包标识和可选版本，不把原始网址交给服务器。其他地方点击 GitHub 链接仍打开网页。
- 桌面端在 `DesktopClerk.ts` 中通过独立分支接收安装链接并路由到 `/apps/install/$packageId`（由 Bottega 自行绘制安装确认页，不信任网页文本，绝不静默安装或预授网页观察权限）。

### 17.2 官方白名单直连校验与静态包硬检查

- MVP 信任内置的官方仓库路径。`OfficialAppAllowlist.ts` 定义每个包的来源和权限上限。仓库数字 ID 只用于本地安装记录。客户端不查询 GitHub REST API，也不验证远端的仓库数字 ID、不可变发布状态或独立签名。
- 当用户打开安装链接或手动检查更新时，`GitHubReleaseFetcher.ts` 从官方仓库的最新发布或指定版本读取 `checksums.json`。用户确认后按预览版本下载 `<packageId>-v<version>.zip`，核对文件长度和预览时的 SHA-256。所有下载地址均由宿主构造。
- `BundleVerifier.ts` 在写入磁盘前对压缩包执行硬检查：限制压缩体积、流式解压总字节数（防 zip bomb）与文件数；拒绝路径穿越、绝对路径、隐藏目录（`.git`/`.bottega`）、Unix 符号链接、大小写折叠重名、未知清单能力、独立数据集的 `ai`、项目型的 `browser`、两类包的 `agent`/`network` 字段及任何外链脚本/CDN/样式引用（`esm.sh`、`cdn.jsdelivr.net`、`<meta http-equiv="refresh">`、外链 `import`、`@import`/`url(http...)`）。

### 17.3 全端沙箱边界与卸载/重装生命周期

- 已安装 App 资产经由 `/api/installed-apps/<installationId>/<snapshotId>/~<grant>/<path>` 提供（同时支持 `/api/app-runtime/*` 的同凭证校验），始终应用 `strictNoExternalScripts: true` 与当前快照前缀限定的 CSP（移除 `esm.sh`/`cdn.jsdelivr.net`、`connect-src 'none'`），并在桌面端通过 `AppFrameNavigation.ts` 与集中 `AppFrameNetworkGuard` 拦截导航逃逸与外联请求。
- 独立数据集的数据库流量经由宿主绑定 `dbTarget: { kind: "appData", environmentId, dataId }` 写入独立隔离库，`appBridge` 显式阻断 `ai.call`、`agent.run`、`files.put` 与项目文件接口。
- 非桌面端（Web / 移动端）按 D-40 约束**不执行外部安装包前端代码**，项目型不加载页面或项目数据，独立数据集访问 `/apps/installed/$installationId` 时直接渲染内置 Space 数据集视图（`SpaceAppDataPage`）。
- 卸载删除本地快照并立即吊销全部资产签名凭证，但**保留** Space 中的隔离数据库、库内隐藏表标记、数据源时区与自动保留策略；重装时可重新关联同一包标识下仍为 `active` 的隔离数据集，严禁接管已通过 `appData.delete` 永久墓碑化（`deleted`）或属于其他包的 `dataId`。
