<div align="center">

<img src="public/mark.svg" width="72" height="72" alt="AI Radar 图标">

# AI Radar · AI 智探

**给程序员的 AI 资讯与职业洞察。每小时读一遍资讯，由 AI 编辑挑出值得看的，并对「AI 时代程序员的职业出路」保持判断，只在证据变了的时候才改判断。**

[![工作流](https://github.com/fsiaonma/elpis-radar/actions/workflows/update-news.yml/badge.svg)](https://github.com/fsiaonma/elpis-radar/actions/workflows/update-news.yml)
![Node.js 22.12 或更高](https://img.shields.io/badge/node-%E2%89%A5%2022.12-09ae78)
[![基于 Elpis 2.2.0](https://img.shields.io/badge/built%20on-Elpis%202.2.0-09ae78)](https://github.com/fsiaonma/elpis)
![54 个信息源](https://img.shields.io/badge/sources-54-09ae78)
![无服务器、无数据库](https://img.shields.io/badge/runs%20on-GitHub%20Actions%20%2B%20Pages-09ae78)

[在线站点](https://fsiaonma.github.io/elpis-radar/) · [快速开始](#快速开始) · [工作原理](#工作原理) · [配置](#配置) · [部署](#部署)

[English](./README.md) · **简体中文**

<a href="https://fsiaonma.github.io/elpis-radar/#career"><img src="docs/screenshots/topic.jpg" alt="AI Radar 议题页：当前结论、置信度和证据" width="900"></a>

</div>

## 简介

AI Radar 基于 [Elpis](https://github.com/fsiaonma/elpis) 构建，面向开发者，尤其是正在转向 AI 应用开发的程序员。

它每小时采集 54 个来源的资讯。一位 AI 编辑逐条判断每条资讯对转向 AI 的程序员有没有用，最新资讯默认只显示值得看的，今日精选也从中选出。这些资讯同时是研究的原料：长期议题由 Topic Agent 负责，它读新资讯、核对原文、和自己已有的判断对比，只在证据足够时更新认知，并把每次变化连同证据记录下来。

整套系统只用 GitHub：Actions 定时运行，认知状态存在仓库的 `radar-cognition` 分支，Pages 发布静态站，Secrets 保管模型密钥。没有服务器和数据库。

## 为什么做 AI Radar

资讯流告诉你今天发生了什么，明天就忘了。AI Radar 保留自己的判断，并让你看到判断是怎么变的。

| | |
|---|---|
| **判断会延续** | 每个议题有一份结构化档案，包含核心判断、已知事实、待验证假设、争议和盲区。每一轮研究都从上一轮接着做。 |
| **证据是逐字引文** | 程序在来源文本中逐字找到引文后才登记，同时记下来源、日期和独立来源标识。 |
| **模型提议，程序决定** | 变化是否写入由确定性的门控决定，门控只会让结论更保守。 |
| **「证据不足」是合法结果** | Agent 可以回答没有足够证据更新认知，这一轮如实记为未更新。 |
| **完整的演变历史** | 每次变化保存原判断、新判断、原因、证据编号、不确定性和复核意见。认知分支的 `git log` 就是版本历史。 |

## 功能

- **今日精选。** 每天北京时间 08:00 从过去 24 小时里编辑判断值得看的资讯中选出。结构固定：头条 3 条、行业与职业 3 条、工具与模型更新 4 条（工程实践类并入这一栏），版本更新合并成一行「版本速览」。每条都写明为什么值得看，同一来源最多 2 条，没有值得看的就少选。保留 30 期，每期可下载 Markdown。
- **最新资讯。** 默认只显示值得看的内容，按日期和类型（发布、实践、观点、行业、招聘）分组，标题和摘要统一为中文，多家报道同一件事时合并成一条并标出家数。点「全部」可以看到其余内容。论文列表、逐提交构建和补丁版本只在搜索和来源页里出现。
- **就业趋势。** 长期议题「AI 时代程序员的职业出路」的当前结论、置信度、正反两面的证据，以及判断变化的完整记录。
- **程序员就业趋势。** 8 家海外公司和 6 家国内公司的在招职位按七类方向归类，加上 Indeed Hiring Lab 的软件开发招聘指数和分岗建议。
- **开源热榜。** 每小时记录一次 GitHub Trending 日榜，保留 24 次记录，显示与上次记录相比的星标变化。
- **精选解读。** 原文读不到或写不成解读的条目，会换成同一栏里的下一条。每天早上的精选生成后，`qwen4-max`（可用 `RADAR_ARTICLE_MODEL` 更换）逐条读原文页面，整理成一篇中文解读，发布为 `read/` 下的静态页面。文章里出现而原文没有的数字，所在句子会被删掉；照搬原文的段落会被丢弃；原文读不到的条目，站内页显示摘要和原文链接。
- **分享。** 每期精选和每篇解读都可以生成带二维码的分享海报，扫码回到对应页面。站长还可以按一次公众号群发来排版（头条和行业各自成篇，工具与模型更新合成一篇，标题和正文逐篇复制；内联样式，不链接回站点）：用 `?owner=1` 打开一次站点，这个浏览器里就会显示按钮，`?owner=0` 关闭。两者都在浏览器里生成，不调用模型。
- **阅读器。** 按 `/` 搜索，支持收藏、关注来源、「上次访问后新增」和深色模式。这些数据只保存在浏览器里。

| 今日精选 | 开源热榜 |
|:---:|:---:|
| [![今日精选](docs/screenshots/daily.jpg)](https://fsiaonma.github.io/elpis-radar/#daily) | [![开源热榜](docs/screenshots/trending.jpg)](https://fsiaonma.github.io/elpis-radar/#trending) |

## 在线站点

**[fsiaonma.github.io/elpis-radar](https://fsiaonma.github.io/elpis-radar/)** 由 GitHub Actions 重建，无需安装、账号或密钥。阅读页面不调用模型。

| 页面 | 内容 |
|---|---|
| [今日精选](https://fsiaonma.github.io/elpis-radar/#daily) | 每日精选和往期 |
| [最新资讯](https://fsiaonma.github.io/elpis-radar/#home) | 编辑判断值得看的资讯，按日期和类型分组，可切换到全部 |
| [就业趋势](https://fsiaonma.github.io/elpis-radar/#career) | 职业议题的结论与证据，含招聘数据和分岗建议 |
| [开源热榜](https://fsiaonma.github.io/elpis-radar/#trending) | 每小时的 GitHub Trending 记录 |
| [认知快照](https://fsiaonma.github.io/elpis-radar/cognition.json) · [Markdown 索引](https://fsiaonma.github.io/elpis-radar/news/index.md) | 同一份结果的 JSON 和 Markdown |

## 快速开始

需要 **Node.js 22.12** 或更高版本。采集资讯和浏览不需要密钥。

```bash
git clone https://github.com/fsiaonma/elpis-radar.git
cd elpis-radar
npm ci
npm start
# 打开 http://127.0.0.1:4187
```

本机服务运行期间每 30 分钟采集一次，只在本机监听。在 macOS 上也可以双击「启动 AI Radar.command」。

模型调用默认关闭。任何兼容 Chat Completions 的服务都可以用来跑一轮研究：

```bash
npm run collect
RADAR_RESEARCH_API_KEY="你的密钥" npm run research
RADAR_RESEARCH_API_KEY="你的密钥" npm run research -- --topic programmer-career --force
```

研究会把公开资讯的标题、摘录和抓取到的网页片段发送给该服务，并产生费用。一个议题一轮大约 5 至 8 万 Token。

### 命令

| 命令 | 用途 |
|---|---|
| `npm start` | 开启本机网站与定时采集。`PORT=4190 npm start` 更换端口 |
| `npm run collect` | 单次联网采集并刷新快照 |
| `npm run daily` | 从本机缓存生成或补全最新日报 |
| `npm run research` | 让到期的 Topic Agent 研究一轮，可加 `-- --topic <id>` 和 `--force` |
| `npm run brief` | 只重新生成当日研究简报 |
| `npm run trending` | 更新当前小时的热榜 |
| `npm run build` | 根据已有缓存重建静态快照 |
| `npm run pages:offline` | 使用本地归档生成 `site/` |
| `npm test` | 运行测试，不访问网络 |

服务运行时请使用网页上的更新按钮，不要同时启动第二个采集进程。

## 工作原理

模型负责提出变化，是否写入认知由程序决定。

```mermaid
flowchart LR
    N[54 个信息源] --> P[感知<br/>按议题范围打分]
    P --> A[Topic Agent<br/>阅读、检索、推理]
    M[(认知状态<br/>radar-cognition 分支)] --> A
    A --> E[证据<br/>逐字引文核对]
    E --> R[复核 Agent<br/>引文是否支撑变化]
    R --> G{门控<br/>确定性规则}
    G -- 采纳 --> M
    G -- 拦截并记录 --> M
    M --> S[静态站<br/>GitHub Pages]
```

| 环节 | 做什么 | 代码 |
|---|---|---|
| 感知 | 按议题的关键词范围给资讯打分，跳过已读条目，每个来源最多取 3 条，疑似提示词注入的条目直接隔离 | [perceive.mjs](lib/cognition/perceive.mjs) |
| 记忆 | 把上一轮的判断、假设、争议、盲区和待研究问题交给 Agent，细节由它用 `recall_cognition` 按需读取 | [state.mjs](lib/cognition/state.mjs)、[session.mjs](lib/cognition/session.mjs) |
| 研究 | Agent 自己决定读哪篇原文，是否检索资料库、Hacker News 或 arXiv | [tools.mjs](lib/cognition/tools.mjs) |
| 验证 | 证据必须是原文的逐字引文，程序在来源文本中核对后才登记 | [evidence.mjs](lib/cognition/evidence.mjs) |
| 推理 | Agent 对每个已有判断给出保留、佐证、补充、质疑、推翻或撤销，并写明原因 | [topic-agent.ts](app/cognition/topic-agent.ts) |
| 演进 | 独立的复核 Agent 逐条检查引文是否支撑变化，之后由确定性的门控决定是否采纳 | [evolve.mjs](lib/cognition/evolve.mjs) |
| 反思 | Agent 列出盲区和下一轮要回答的问题，它们成为下一轮的研究任务 | [cycle.mjs](lib/cognition/cycle.mjs) |

**门控规则。**

- 没有本轮新登记的引文，任何判断都不会改动。
- 置信度由独立来源数封顶：1 个来源最高为低，2 个为中，3 个及以上才允许高。同一域名、同一 GitHub 组织、同一篇论文算一个来源。
- 推翻或撤销已有判断，需要至少 2 个独立来源的反面证据，并且复核 Agent 同意。条件不足时降为「受到挑战」，并把分歧记为一条争议。复核不可用时不允许推翻。
- 陈述里出现的数字必须能在所引的引文中找到。事实只能由标注为事实的引文支撑。

**认知档案。** 每个议题在 `topics/<id>/` 下保存 `state.json`、`evidence.json` 和 `runs.json`。状态里有议题定义与研究目标、带置信度和正反证据的核心判断、已知事实、尚未验证的假设（推断、预测或观点）、相互冲突的证据、盲区、演变历史，以及最近一次研究的 Token 用量和被拦截的提议。

**研究简报。** 素材只有各议题当期登记的变化和事实。简报由编辑 Agent 撰写，每一句都必须引用素材编号。引用不存在、类型不符或数字对不上的句子会被丢弃，栏目没有合格内容时留空。没有模型时按素材直接汇编。

### 议题

当前只研究一个议题：AI 时代程序员的职业出路。[config/topics](config/topics) 里还有五个已停用的议题（AI Coding、AI Agent、大模型格局、AI 原生应用、AI 基础设施），配置里标了 `"enabled": false`，不参与研究，也不在站点上显示。去掉这一行就能重新启用，站点的「就业趋势」页面只展示职业议题。

新增议题只需要加一个 JSON 文件，不改代码。构建时 [topic-agents.mjs](scripts/topic-agents.mjs) 为每个文件生成一个 Elpis Agent。

```json
{
  "id": "edge-ai",
  "title": "端侧 AI",
  "definition": "模型在手机和个人电脑上的本地运行。",
  "goal": "判断端侧推理何时成为默认选择。",
  "coreQuestions": ["哪些任务已经适合在端侧完成？"],
  "scope": {
    "description": "端侧模型、推理框架和芯片。",
    "include": [{ "term": "on-device", "weight": 2 }, "端侧"],
    "exclude": [],
    "excludeSources": ["arxiv-cv"]
  },
  "cadenceHours": 24,
  "priors": ["可选：作为待验证假设进入档案的起始观点"]
}
```

`cadenceHours` 是研究间隔，`scope.include` 决定哪些资讯与议题相关，`enabled: false` 可以停用一个议题。

**人工问题和判断。** 在 [config/research-input.json](config/research-input.json) 追加条目，`type` 可以是 `question`、`judgment` 或 `feedback`，`topic` 填议题 id 或 `*`。人工判断不会被当成事实，它作为「观点」类假设进入档案，只有 Agent 找到引文后状态才会变化。文件中现有的两条是示例。

### 基于 Elpis

认知引擎没有自带 Agent 框架，运行在 Elpis 的原生能力上。

| Elpis 能力 | 用法 |
|---|---|
| Job | [topic-research](app/jobs/topic-research.job.ts)、[research-brief](app/jobs/research-brief.job.ts)、[collect-news](app/jobs/collect-news.job.ts)、[daily-report](app/jobs/daily-report.job.ts) 和 [github-trending](app/jobs/github-trending.job.ts)，都经 `jobStart` 运行 |
| Module | [CognitionService](app/modules/cognition/cognition.service.ts) 负责加载状态、调度 Agent 和发布。[RadarService](app/modules/radar/radar.service.ts) 供本地定时器、命令行和 Pages 构建共用 |
| Agent | 每个议题一个 `topic-<id>`，另有 [cognition-reviewer](app/agents/cognition-reviewer.agent.ts)、[brief-editor](app/agents/brief-editor.agent.ts)、[industry-analyst](app/agents/industry-analyst.agent.ts) 和给资讯打分的 [news-editor](app/agents/news-editor.agent.ts) |
| Skill | [recall_cognition](app/skills/recall-cognition.skill.ts)、[search_signals](app/skills/search-signals.skill.ts)、[search_external](app/skills/search-external.skill.ts)、[read_source](app/skills/read-source.skill.ts)、[record_evidence](app/skills/record-evidence.skill.ts)、[read_history](app/skills/read-history.skill.ts) |
| 编排 | Elpis 的规划、执行、观察循环驱动研究，步数上限来自 `ai.runtime.maxIterations` |
| Trace 与评测 | 每轮的 `runId`、步骤概要和 `runAssertions` 结果写入 `runs.json`，可与本机 `.elpis/trace` 对照 |

## 配置

每项模型功能在设置密钥前都是关闭的。密钥只放在环境变量或 GitHub Secrets 里，不要写入项目文件。

| 变量 | 默认 | 用途 |
|---|---|---|
| `RADAR_RESEARCH_API_KEY` | – | 启用议题研究和研究简报 |
| `RADAR_RESEARCH_BASE_URL` / `RADAR_RESEARCH_MODEL` | 百炼北京地域 / `qwen-plus` | 任何兼容 Chat Completions 的服务 |
| `RADAR_DAILY_API_KEY` | – | 启用资讯的编辑判断（值得看、类型、中文标题和理由）以及日报里的就业解读和分岗建议 |
| `RADAR_API_KEY` / `RADAR_MODEL` | – | 启用单条资讯的中文摘要，结果保存在 `data/summaries.json` |
| `RADAR_BASE_URL` | `https://api.openai.com/v1` | 摘要使用的接口地址，仅支持 HTTPS 或本机 HTTP |
| `RADAR_AI_LIMIT` | `5` | 每轮摘要条数，0 至 30 |
| `RADAR_DEBUG` | – | 设为 `1` 可在终端看到原始错误 |
| `PORT` | `4187` | 本机服务端口 |

研究的限制在 [config/research.json](config/research.json) 调整。

| 配置 | 默认 | 含义 |
|---|---|---|
| `maxTopicsPerRun` | 1 | 每次运行最多研究几个议题，其余排到下一轮 |
| `dailyTokenBudget` | 80000 | 每个北京时间自然日的 Token 上限，用完后当日不再研究 |
| `minRunTokens` | 60000 | 当日剩余额度低于这个数就不再开始新一轮，留到第二天 |
| `maxSteps` | 10 | 单个 Agent 的最大规划步数 |
| `maxToolCalls` / `maxReads` / `maxExternalSearches` | 14 / 3 / 2 | 单轮工具调用、全文阅读和外部检索次数 |
| `runTimeoutMs` | 300000 | 单个议题的研究时限 |
| `maxFailuresPerDay` | 2 | 同一议题当日失败达到次数后暂停 |
| `minIndependentForRevision` | 2 | 推翻判断所需的独立来源数 |

**Pages 端预算。** 线上站点按北京时间自然日核算，共 35 万 Token：就业解读 3 万，资讯的编辑判断 6 万，精选解读（读原文后整理成文）15 万，议题研究 8 万，每日简报 2 万，开源热榜 1 万。每次调用前按估算的 Token 数和输出上限预留，返回用量后结算。额度用完属于正常跳过：不记为失败，不占用当日的失败次数，第二天继续。Actions Summary 列出分项数字。工作流中断可能丢失当轮用量，建议同时配置供应商费用上限。

## 部署

[部署与验证指南](DEPLOY.md) · [GitHub Actions 工作流](.github/workflows/update-news.yml)

GitHub Actions 计划在每小时整点和半点运行。先采集并去重，把变化保存到 `radar-data` 分支；随后按相关重要新资讯、人工输入或周一复查触发研究，结果保存到 `radar-cognition` 分支；全部校验通过后才发布静态站。定时运行可能延迟。

部署自己的一份：

1. 把源码推到自己的仓库，默认分支为 `main`。
2. 在 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 可选：新建仓库密钥 `DASHSCOPE_API_KEY`（百炼北京地域），启用编辑判断、日报解读和议题研究。研究要换用其他服务时，设置密钥 `RADAR_RESEARCH_API_KEY` 以及变量 `RADAR_RESEARCH_BASE_URL` 和 `RADAR_RESEARCH_MODEL`。
4. 在 **Actions → AI Radar** 查看首次运行。站点地址通常是 `https://OWNER.github.io/REPO/`。

没有密钥也能采集并发布就业图表和按推荐分选出的基础日报（没有编辑判断时，最新资讯显示全部内容），并展示随项目提供的 `data/cognition-seed` 中的认知。公开仓库意味着网站、源码、资讯归档和认知状态均可公开访问。

## 可靠性与安全

- **幂等与去重。** 议题未到研究间隔时不会运行。已读资讯按条目 ID 记录，证据按网址和引文的哈希去重。
- **失败恢复。** 一轮研究失败时认知保持原样，资讯保持未读，下一轮重试。运行记录只写入固定的失败类别，不写模型或接口的原始返回。
- **并发。** 工作流用并发组串行执行。认知分支只接受快进推送，基于旧状态的运行无法覆盖新状态。
- **提示词注入。** 外部文本只作为数据。采集的条目和抓取的网页先过滤疑似指令的句子。模型不能提供网址，`read_source` 只接受已列出的来源编号，并拒绝非 HTTPS、IP 字面量和内网地址。
- **敏感信息。** 写入状态、发布快照和推送分支前都会扫描密钥格式以及凭据类环境变量的值，命中即停止。

## 数据与限制

- **信息源。** [lib/feeds.mjs](lib/feeds.mjs) 配置 54 个来源，通过 RSS、Atom、GitHub 发布记录、官方日志或站点公开的列表接口获取。综合类来源只收录标题或摘要提到 AI 的条目，每源每次最多保留 18 条。
- **资料库。** `data/cache.json` 保留近 30 天的记录和每个来源最近的一条，总量上限 5000。某个来源出错会保留历史数据。
- **分层。** arXiv 论文列表、llama.cpp 的逐提交构建和各项目的补丁版本属于背景材料：可以搜索，研究也会读，但不进资讯列表和今日精选。
- **编辑判断。** [lib/editor.mjs](lib/editor.mjs) 把近三天的新资讯分批交给模型，每条只判断一次：0 至 3 分的阅读价值、类型、中文标题、一句事实摘要和值得看的理由。2 分及以上才算值得看。这是模型的判断，可能看走眼，原文标题和摘录在详情里可以展开。
- **去重与合并。** [lib/rank.mjs](lib/rank.mjs) 基于规范化 URL、明确的产品版本及同日同标题合并内容。不同媒体对同一事件的改写由编辑模型识别后并成一条，可能有漏并或误并。
- **招聘数据。** 海外职位来自 [Ashby 公开职位接口](https://developers.ashbyhq.com/docs/public-job-posting-api)，国内职位来自各公司官网，市场指数节选自 [Indeed Hiring Lab](https://github.com/hiring-lab/job_postings_tracker)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。这些都是样本，不能据此推断录用人数，也不能代表任何国家的全行业。
- **生成内容。** 引用和结构校验无法保证模型对原文的理解完全准确。发布信息和研究主张应以原始链接为准。

## 项目结构

```text
app/
  agents/            cognition-reviewer、brief-editor、industry-analyst、news-editor
  cognition/         Topic Agent 定义与会话
  jobs/              collect-news、daily-report、github-trending、topic-research、research-brief
  modules/           radar 与 cognition 两个 NestJS 模块
  skills/            Agent 调用的工具：回忆、检索、阅读、登记证据
config/
  topics/            每个议题一个 JSON 文件
  research.json      研究限制与预算
  research-input.json  人工问题、判断和反馈
lib/
  cognition/         感知、状态、证据、演进、周期、简报、发布
  feeds.mjs          54 个信息源
  rank.mjs           去重、分层与评分
  editor.mjs         编辑判断与同一事件合并
  daily.mjs、trending.mjs、hiring*.mjs、market.mjs
public/              静态阅读器：index.html、app.js、样式、图标
scripts/             Pages 构建、研究运行、归档、Topic Agent 生成
data/                人工精选条目（默认为空），以及来自真实研究的认知起点数据
test/                解析、去重、快照和认知门控的测试
```

## 致谢

AI Radar 是应用仓库。Job、Agent、Skill、编排和 Trace 来自底层的 NestJS + Vue 框架 [Elpis](https://github.com/fsiaonma/elpis)。

站点标志与背景图为本项目制作。产品图标来自 [Lobe Icons](https://github.com/lobehub/lobe-icons)，保留了 [MIT 许可证](public/logos/LICENSE)。商标属于各自所有者。新闻条目均附有原始链接。
