# AI Radar

[今日精选](https://fsiaonma.github.io/elpis-radar/#daily) · [最新资讯](https://fsiaonma.github.io/elpis-radar/#home) · [趋势洞察](https://fsiaonma.github.io/elpis-radar/#insight) · [开源热榜](https://fsiaonma.github.io/elpis-radar/#trending) · [技术雷达](https://fsiaonma.github.io/elpis-radar/#radar) · [运行记录](https://github.com/fsiaonma/elpis-radar/actions/workflows/update-news.yml) · [认知快照 JSON](https://fsiaonma.github.io/elpis-radar/cognition.json)

AI Radar 是基于 [Elpis](https://github.com/fsiaonma/elpis) 的 AI 行业认知引擎，面向开发者，尤其是正在转向 AI 应用开发的程序员。它仍然每小时采集 54 个来源的资讯、出日报和热榜，但这些资讯现在是原料：每个长期议题由一个 Topic Agent 负责，它读新资讯、核对原文、和自己已有的判断对比，只在证据足够时更新认知，并把每次变化连同证据记录下来。

整套系统只用 GitHub：Actions 定时运行，认知状态存在仓库的 `radar-cognition` 分支，Pages 发布静态站，Secrets 保管模型密钥。没有服务器和数据库。

## 认知引擎怎么工作

```
资讯采集 → 议题关联 → Agent 自主研究 → 证据提取与验证 → 历史认知对比
        → 认知更新或修正 → 持久化认知状态 → 发布研究成果
```

| 环节 | 做什么 | 代码 |
|---|---|---|
| 感知 | 按议题的关键词范围给资讯打分，跳过已读条目，每个来源最多取 3 条，疑似提示词注入的条目直接隔离 | [perceive.mjs](lib/cognition/perceive.mjs) |
| 记忆 | 每轮开始时把上一轮的判断、假设、争议、盲区和待研究问题交给 Agent，细节由它用 `recall_cognition` 按需读取 | [state.mjs](lib/cognition/state.mjs)、[session.mjs](lib/cognition/session.mjs) |
| 研究 | Agent 自己决定读哪篇原文、是否检索资料库、Hacker News 或 arXiv 来补充证据 | [tools.mjs](lib/cognition/tools.mjs) |
| 验证 | 证据必须是原文的逐字引文，程序在来源文本中核对后才登记，并记下来源、日期、是否过期和独立来源标识 | [evidence.mjs](lib/cognition/evidence.mjs) |
| 推理 | Agent 对每个已有判断给出保留、佐证、补充、质疑、推翻或撤销，并写明原因 | [topic-agent.ts](app/cognition/topic-agent.ts) |
| 演进 | 独立的复核 Agent 逐条检查引文是否支撑变化，之后由确定性的门控决定是否采纳 | [evolve.mjs](lib/cognition/evolve.mjs) |
| 反思 | Agent 列出盲区和下一轮要回答的问题，它们成为下一轮的研究任务 | [cycle.mjs](lib/cognition/cycle.mjs) |

模型只负责提出变化，是否写入认知由程序决定，而且程序只会让结论更保守：

- 没有本轮新登记的引文，任何判断都不会改动。Agent 可以回答「暂无足够证据更新认知」，这一轮会如实记为未更新。
- 置信度由独立来源数封顶：1 个来源最高为低，2 个为中，3 个及以上才允许高。同一域名、同一 GitHub 组织、同一篇论文算一个来源。
- 推翻或撤销已有判断，需要至少 2 个独立来源的反面证据，并且复核 Agent 同意。条件不足时降为「受到挑战」，并把分歧记为一条争议。复核不可用时不允许推翻。
- 陈述里出现的数字必须能在所引的引文中找到。事实只能由标注为事实的引文支撑。
- 每次变化写入演变记录：原判断、新判断、变化原因、证据编号、不确定性、复核意见和时间。

### 认知档案

每个议题一份结构化档案，存放在 `topics/<id>/state.json`，与 `evidence.json`（证据）和 `runs.json`（研究记录）放在一起。

| 内容 | 说明 |
|---|---|
| 议题定义与研究目标 | 来自议题配置 |
| 当前核心判断 | 类型为推断，带置信度、支持证据、反面证据和不确定性 |
| 已知事实 | 每条至少一条事实类引文 |
| 尚未验证的假设 | 分为推断、预测、观点，来源标明是议题设定、Agent 还是人工 |
| 相互冲突的证据 | 包括 Agent 想推翻但证据不足的情况 |
| 认知盲区与待研究问题 | 下一轮的研究方向 |
| 认知演变历史 | 形成、佐证、修订、受到挑战、出现争议、推翻、撤销 |
| 最近一次研究 | 结果、摘要、读取的资讯数、新证据数、被拦截的提议和 Token 用量 |

### 议题

内置六个议题，配置在 [config/topics](config/topics)：AI 时代程序员的职业出路、AI Coding 与软件工程范式演进、AI Agent 技术与工程体系演进、全球大模型能力与竞争格局、AI 原生应用与商业模式演进、AI 基础设施与算力成本演进。

新增议题只需要在该目录加一个 JSON 文件，不改代码。构建时 [topic-agents.mjs](scripts/topic-agents.mjs) 为每个文件生成一个 Elpis Agent。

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

### 人工问题、判断和反馈

在 [config/research-input.json](config/research-input.json) 追加条目，下一轮研究会读到。`type` 可以是 `question`、`judgment` 或 `feedback`，`topic` 填议题 id 或 `*`。

人工判断不会被当成事实。它作为「观点」类假设进入档案，只有 Agent 找到引文后状态才会变化。文件中现有的两条是示例，作者标为「示例」，请替换成真实内容。

### 每日研究简报

简报显示在[趋势洞察](https://fsiaonma.github.io/elpis-radar/#insight)的顶部，每天北京时间 08:00 后最多自动生成一份，当天之后完成的研究计入下一份。顶部是一行不超过二十个字的短标题和两三句解释，右上角的下拉框切换日期。「近期变化」直接展示，当期有新判断或新事实的议题各占一条，编辑漏写的议题由程序用该议题的原始记录补上。得到验证的判断、需要重新审视的判断、争议和待思考的问题放在「简报的其余内容」里，默认展开，可以折叠，没有内容的栏目不显示。与程序员职业相关的启示显示在「AI 时代程序员的职业出路」议题页。旧的 `#brief` 链接会打开趋势洞察。

素材只有各议题当期真实发生的认知变化和新登记的事实。简报编辑 Agent 写出的每一句都必须引用素材编号，引用不存在、类型不符或数字对不上的句子会被丢弃，栏目没有合格内容时留空。标题和解释里的数字同样要能在素材中找到。没有模型时按素材直接汇编。

### 基于 Elpis

认知引擎没有自带 Agent 框架，运行在 Elpis 的原生能力上。

| Elpis 能力 | 用法 |
|---|---|
| Job | [topic-research](app/jobs/topic-research.job.ts) 和 [research-brief](app/jobs/research-brief.job.ts)，与采集任务一样经 `jobStart` 运行 |
| Module | [CognitionService](app/modules/cognition/cognition.service.ts) 负责加载状态、调度 Agent 和发布 |
| Agent | 每个议题一个 `topic-<id>`，另有 [cognition-reviewer](app/agents/cognition-reviewer.agent.ts) 和 [brief-editor](app/agents/brief-editor.agent.ts) |
| Skill | [recall_cognition](app/skills/recall-cognition.skill.ts)、[search_signals](app/skills/search-signals.skill.ts)、[search_external](app/skills/search-external.skill.ts)、[read_source](app/skills/read-source.skill.ts)、[record_evidence](app/skills/record-evidence.skill.ts) |
| 编排 | Elpis 的规划、执行、观察循环驱动研究，步数上限来自 `ai.runtime.maxIterations` |
| Trace 与评测 | 每轮的 Elpis `runId`、步骤概要和 `runAssertions` 结果写入 `runs.json`，可与本机 `.elpis/trace` 对照 |

### 预算、失败与安全

Pages 端按北京时间自然日核算，预算 20 万 Token：精选含就业解读 2 万，最新资讯 3 万，议题研究 10 万，每日简报 3 万，开源热榜与技术雷达各 1 万。简报一次要读入各议题当期的全部记录，预留按请求字节计算，所以额度比实际用量（约 1 万）高。每次调用前按请求字节和输出上限预留，返回用量后结算，未确认的用量保留预估。Actions Summary 列出分项输入、输出、预留；账本随 `radar-cognition` 保存。工作流中断或归档失败可能丢失当轮用量，建议同时配置供应商费用上限。阅读静态页面不调用模型。

资讯批量翻译按原文内容缓存，项目简介按仓库名缓存，周一早刊后按新闻与既有判断生成技术阶段观察，缺少有效引用时不展示新判断。原文仍供议题研究核查。

预算在 [config/research.json](config/research.json) 调整。

| 配置 | 默认 | 含义 |
|---|---|---|
| `maxTopicsPerRun` | 2 | 每次运行最多研究几个议题，其余排到下一轮 |
| `dailyTokenBudget` | 100000 | 每个北京时间自然日的 Token 上限，用完后当日不再研究 |
| `maxSteps` | 10 | 单个 Agent 的最大规划步数 |
| `maxToolCalls` / `maxReads` / `maxExternalSearches` | 14 / 3 / 2 | 单轮工具调用、全文阅读和外部检索次数 |
| `runTimeoutMs` | 300000 | 单个议题的研究时限 |
| `maxFailuresPerDay` | 2 | 同一议题当日失败达到次数后暂停 |
| `minIndependentForRevision` | 2 | 推翻判断所需的独立来源数 |

- **幂等与去重** 议题未到研究间隔时不会运行。已读资讯按条目 ID 记录，证据按网址和引文的哈希去重，同一条引文不会算作新证据。
- **失败恢复** 一轮研究失败时认知保持原样，资讯保持未读，下一轮重试。运行记录只写入固定的失败类别，不写模型或接口的原始返回。
- **并发** 工作流用并发组串行执行。认知分支只接受快进推送，基于旧状态的运行无法覆盖新状态。
- **版本** `radar-cognition` 分支每次研究一个提交，提交说明列出各议题的认知版本号，`git log` 就是认知的版本历史。
- **提示词注入** 外部文本只作为数据。采集的条目和抓取的网页先过滤疑似指令的句子。模型不能提供网址，`read_source` 只接受已列出的来源编号，并拒绝非 HTTPS、IP 字面量和内网地址。人工输入同样经过过滤。
- **敏感信息** 写入状态、发布快照和推送分支前都会扫描密钥格式以及当前进程中凭据类环境变量的值，命中即停止。认知分支只允许固定的几类文件。

## 验收对照

| 要求 | 验证方式 |
|---|---|
| 同一 Topic Agent 跨多次运行继承认知 | [cognition-job.test.mjs](test/cognition-job.test.mjs) 用真实的 Elpis 编排和 git 分支模拟多个互不共享磁盘的运行；随项目提供的 [起点数据](data/cognition-seed) 是其中五个议题两到三轮真实研究的结果 |
| 新信息能支持、补充、挑战或推翻已有判断 | [cognition.test.mjs](test/cognition.test.mjs) 覆盖形成、佐证、受到挑战、复核缺席和推翻的完整序列 |
| 每次变化有证据和可追溯记录 | 发布前 [validateCognition](lib/cognition/publish.mjs) 检查每条演变记录的原因、证据和原判断，缺失则停止发布 |
| 证据不足时不编造、不强行更新 | 无新证据的改写、找不到出处的数字、非逐字引文都会被拦截，测试中逐一断言 |
| 新增议题无需修改核心代码 | 测试中只写入一个 JSON 文件即可生成 Agent 并完成一轮研究 |
| Pages 可独立展示研究成果与演变历史 | `npm run pages:offline` 生成的 `site/` 含 `cognition.json`、`research/*.md` 和 `briefs/*.md`，阅读器只读这些静态文件 |
| 真正基于 Elpis | 见上表，研究经 Elpis Job、Agent、Skill 和编排器运行 |
| 至少一个议题的真实多轮研究 | `data/cognition-seed` 中的运行记录来自真实资讯和真实模型调用，含被门控拦截的提议 |

## 首次运行

需要 Node.js 22.12 或更高版本。进入 AI Radar 项目目录后执行以下命令。

```sh
npm ci
npm start
```

[Elpis 2.1.5](https://www.npmjs.com/package/@fsiaonma/elpis/v/2.1.5) 已包含编译好的 Job 入口。首次安装只需 AI Radar 这一个仓库。本地和 GitHub Actions 都按 `package-lock.json` 安装相同版本，详见 [部署说明](DEPLOY.md)。

## Elpis Job 与行业日报

| 任务 | 实际作用 |
|---|---|
| [collect-news](app/jobs/collect-news.job.ts) | 聚合资讯，检查当小时热榜，生成到期日报与就业趋势解读 |
| [daily-report](app/jobs/daily-report.job.ts) | 只读已采集的素材，生成或补全最近一期日报，不重新抓取来源 |
| [github-trending](app/jobs/github-trending.job.ts) | 单独检查热榜，有本小时的成功记录时直接复用 |

本地定时器、命令行和 Pages 构建通过 [runRadar](lib/run.mjs) 调用同一个 [RadarService](app/modules/radar/radar.service.ts)。Elpis 自动发现编译后的任务、业务模块、Agent 和 Skill。任务运行无需启动 Web 服务。浏览器读取静态结果，保留搜索、收藏和历史日报。

[行业分析师](app/agents/industry-analyst.agent.ts) 接收入选资讯的标题、来源和摘录、少量公开职位的分类和标题，以及美国招聘指数的观测日期与变化方向。它可以调用 [read_history](app/skills/read-history.skill.ts)，查看前七期的标题和首条建议，减少重复。生成的一至三条建议写明适用人群、动手步骤和验收标准。[校验器](app/analysis/analyst.ts) 检查字段、长度、原文编号和数字。网页与 Markdown 共享同一份 `daily[].analysis`，链接按本期真实资讯 ID 解析。引用和结构校验无法保证模型对原文的理解完全准确。

默认关闭模型调用。若已配置百炼北京地域的 `DASHSCOPE_API_KEY`，可在本机采集后用以下方式仅为一次命令启用 [千问兼容接口](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)。

```sh
npm run collect
RADAR_DAILY_API_KEY="$DASHSCOPE_API_KEY" npm run daily
```

也可在需要自动解读的进程中设置 `RADAR_DAILY_API_KEY`。该配置独立于单条资讯摘要。默认使用 `qwen-plus`，会发送上述公开资料，可能产生模型费用。每期成功后复用结果，首轮回填只分析当期。模型超时、认证失败或结果无效时，先发基础日报，下轮自动补试一次。排除故障后可用 `npm run daily` 手动重试未成功的最新一期。离线构建和热榜任务不会调用模型。运行记录位于本机 `.elpis/`，不会打包到网站。

## 在本机运行一轮研究

研究默认关闭，不设密钥时只会同步议题配置并用已有状态重建页面。任何兼容 Chat Completions 的服务都可以使用。

```sh
npm run collect
RADAR_RESEARCH_API_KEY="你的密钥" npm run research
RADAR_RESEARCH_API_KEY="你的密钥" npm run research -- --topic ai-coding --force
```

默认使用百炼北京地域的 `qwen-plus`。换用其他服务时再设置 `RADAR_RESEARCH_BASE_URL` 和 `RADAR_RESEARCH_MODEL`。研究会把公开资讯的标题、摘录和抓取到的网页片段发送给该服务，并产生费用，一个议题一轮大约 3 至 5 万 Token。排查失败原因时加上 `RADAR_DEBUG=1` 可在终端看到原始错误。

## GitHub Pages 云端模式

[部署与验证指南](DEPLOY.md) · [GitHub Actions 工作流](.github/workflows/update-news.yml)

GitHub Actions 计划在每小时整点和半点采集资讯，去重后将变化保存在独立的 `radar-data` 分支。随后按相关重要新资讯、人工输入或周一复查触发研究，结果保存在 `radar-cognition` 分支。全部校验成功再发布静态站。任务在云端运行，本机可以关机。在线阅读器提供检查更新、搜索、收藏、关注和技术雷达。定时运行可能延迟，日报和热榜共用这条工作流。

## 在哪里看就业分析

打开趋势洞察里的议题[「AI 时代程序员的职业出路」](https://fsiaonma.github.io/elpis-radar/#topic/programmer-career)。页面先给出这个议题的结论，接着是「程序员就业趋势」：招聘数据、工作与求职解读，以及前端、后端、客户端、测试、架构和 AI 应用的分岗建议。报告按期生成，引用当期今日精选的报道，可以在报告上方切换期数。今日精选里每期只保留一行入口。点击今日精选的「下载精选」仍可保存包含就业部分的完整 Markdown 报告。分享某期可用 `#topic/programmer-career/career/YYYY-MM-DD`，旧的 `#daily/YYYY-MM-DD/career` 和 `#daily/YYYY-MM-DD/roles` 会跳转过去。

- **岗位观察** 来自 [Ashby 公开职位接口](https://developers.ashbyhq.com/docs/public-job-posting-api)。采集 OpenAI、Perplexity、Cohere、ElevenLabs、Notion、Supabase、Replit 和 Ramp 的公开在招公告。按职位标题匹配六类方向，按链接去重，同一公告只归一类。按北京时间统计截至出刊前一天的近 7 天、此前 7 天与近 30 天，以最近一次发布时间为准。含重发，不含已下架和无法归类的职位，0 表示未匹配到。不能由此推断新增录用人数或中国市场走势。
- **国内样本** 读取腾讯、阿里巴巴、网易、字节跳动、米哈游与拼多多（公开校招池）等官网列表接口，并预留唯品会、虎牙、欢聚时代入口；按中文职位标题归入六类方向。有更新时间的岗位按最近一次更新统计，米哈游仅统计当前在招列表。与海外表分开展示，不能代表国内全行业。
- **市场参照** 节选 [Indeed Hiring Lab 的美国行业数据](https://github.com/hiring-lab/job_postings_tracker/blob/master/US/job_postings_by_sector_US.csv)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。取软件开发在招职位的季调指数，按过去 7 天移动平均，2020-02-01 为 100。图表以不晚于当期的最新观测日为终点，展示连续 31 个值，计算与 7 天前、30 天前的点差。源数据按周更新，可能滞后。序列不连续或滞后超过 45 天时不展示。
- **AI 解读** 用当日技术新闻分析就业走向与各岗位任务变化。招聘数据由程序单独统计。当前期成功生成后复用，旧刊按原样保留。数据源缺失和模型失败互不阻塞。离线构建不会拉取新数据。

## 日报和热榜

- **今日精选** 是默认首页。每天北京时间 08:00 后首轮成功采集出刊，覆盖昨日 08:00（含）至今日 08:00（不含）。只有日期的新闻归入次日早刊。首次从现有数据回填最近 7 天，以主题、来源多样性和推荐分选出最多 8 条，同一来源最多 2 条，保留 30 期。新版日期为出刊日，旧版保留自然日标签。点击标题看原文，选择日期可回看和下载当期 Markdown。已出刊的选题保持不变。缺少中文解读时沿用原文，没有合适条目时跳过出刊。
- **开源热榜** 每个自然小时首次运行读取 [GitHub Trending 日榜](https://github.com/trending?since=daily)，最多保留最近 24 小时的 24 次成功记录。上次采集失败时保留原榜并在下一轮重试，缺失的小时不补造数据。最新榜单的默认视图置顶 [Elpis](https://github.com/fsiaonma/elpis)，仅在项目实际入榜时显示排名与星标。筛选、手动排序和历史榜单沿用原始数据。排名与今日新增星标取自 GitHub，较上次的变化为两次成功采集时的总星标差，首次出现时显示「—」。AI 筛选基于项目名和简介关键词，可能有误差。
- 通过 `#daily/YYYY-MM-DD` 可以直达某一期，静态文件存放于 `news/YYYY-MM/ai-news-YYYY-MM-DD.md`。[Markdown 索引](https://fsiaonma.github.io/elpis-radar/news/index.md)包含所有可下载的期数。最新 JSON 里的 `daily`、`trending` 和 `trendHistory` 分别对应日报、最近一次榜单和先前采集的榜单。

## 打开本机网站

首次安装完成后，在 macOS 上双击「启动 AI Radar.command」。脚本会打开 [本地网站](http://127.0.0.1:4187/)。保持终端运行即可每 30 分钟更新一次，按 Control+C 停止。电脑休眠、关机或本机服务退出期间不会采集。服务只在本机监听。

下载源码后先执行 `npm run build`，再打开 [public/index.html](public/index.html) 可以离线浏览最近一次快照。快照模式不会自行联网更新，收藏与关注按浏览器和访问地址分别保存。

在项目目录里也可运行以下命令。

| 命令 | 用途 |
|---|---|
| `npm start` | 开启本机网站与定时采集 |
| `PORT=4190 npm start` | 更换监听端口 |
| `npm run collect` | 单次联网采集并刷新快照，适合独立定时任务 |
| `npm run daily` | 从本机缓存生成或补全最新日报 |
| `npm run research` | 让到期的 Topic Agent 用本机缓存研究一轮，可加 `-- --topic <id>` 和 `--force` |
| `npm run brief` | 只重新生成当日研究简报 |
| `npm run trending` | 按自然小时单独更新热榜 |
| `npm run pages:offline` | 使用本地归档生成 `site/`，优先使用 `.radar/cache.json` |
| `npm run build` | 仅根据已有缓存重建静态快照 |
| `npm test` | 运行不访问网络的测试 |

运行服务时请使用网页上的更新按钮，避免同时运行第二个采集进程。重启时如果上一次检查距今不足 30 分钟，服务会等到下一次应采集的时刻。手动更新之间至少间隔 1 分钟。

## 使用

- 「趋势洞察」集中了所有分析内容。顶部是当日简报的标题和近期变化，下面是各议题的一句话结论。点击议题先看到当前结论和最近变化，已知事实、待验证假设、争议、下一步研究方向、全部变化记录和研究记录收在「研究过程与依据」里，点击展开。每条证据可展开查看原文引文和来源链接。
- 「最新资讯」展示资讯，可按推荐分或时间排序。同一来源连续出现 4 条及以上时只显示前 2 条，其余折叠成一行「还有 N 条」，点击展开；arXiv 的三个分类按一个来源计算。点击正文查看影响、建议和原始链接。没有解读的条目保留来源摘录或仅提供标题与原文。按 / 搜索。
- 点击「信息源」可查看每个来源上次响应的状态和记录数，关注感兴趣的来源，再到最新资讯的「全部内容」菜单切换为「已关注」或「上次访问后新增」。新条目以首次收录时间为准。书签、已读记录和主题只保存在当前浏览器。
- 「技术雷达」统计当前资料库里关键词按日出现的文章数，使用北京时间，包含当日。点击话题可查看同一时间范围内的文章。统计窗口包含未完整采集的日期，因此只适合观察本站资料，不能推断全网热度。
- GitHub 版本流只提供更新时间时，将其用作排序时间。其他来源如果只标记日期，则以来源日期为准。发布信息、研究主张和编辑建议应以原始链接为准。

## 数据路径

- `lib/feeds.mjs` 配置 54 个信息源。通过 RSS、Atom、GitHub 发布记录、官方日志或站点公开的列表接口获取。国内来源有量子位、InfoQ 中文、机器之心、36氪、极客公园和知乎热榜，其中综合类来源只收录标题或摘要提到 AI 的条目，每源每次最多保留 18 条合格记录，默认 6 个并发、10 秒超时。仅收集可解析的时间及 HTTP(S) 原文。来源响应成功可能仍无符合条件的条目。
- `data/cache.json` 保存来源状态和已采集记录。保留近 90 天及各来源最近发布的记录，总量上限 5000。某个来源出错会保留历史数据。
- `data/curated.json` 是随项目交付的 32 条中文精选，包含来源、原文日期、影响与建议。可以继续追加条目并运行离线构建。精选不随普通缓存过期。
- `lib/rank.mjs` 基于规范化 URL、明确产品版本及同日同标题合并内容，优先保留精选。规则可能漏掉不同媒体对同一事件的改写。推荐分考虑实用性、来源、变化程度、时效、证据，并降低旧消息、小补丁以及 arXiv、llama.cpp 这类高频来源的排序。
- `data/cognition/` 是本机的认知状态，不进入版本库。首次运行从 `data/cognition-seed/` 复制。线上使用 `radar-cognition` 分支，两者互不覆盖。
- `public/cognition.js`、`public/cognition.json`、`public/research/` 和 `public/briefs/` 是供页面读取和下载的研究成果，由研究任务生成。
- `public/snapshot.js` 是供页面读取的合并结果。采集成功时间和采集尝试时间分开记录。不要在一个浏览器页面同时打开多份手动采集任务。
- `server.mjs` 提供只读资讯接口 `GET /api/news`、状态接口 `GET /api/status` 和仅限同源的刷新接口 `POST /api/refresh`。此服务仅用于本机。云端模式只部署静态文件，不需要运行此服务。

## 可选的中文 AI 摘要

默认关闭，普通采集不需要密钥。可在服务器的环境变量中设置 `RADAR_API_KEY` 和 `RADAR_MODEL` 后重新启动。默认兼容地址为 `https://api.openai.com/v1`，也可以设置 `RADAR_BASE_URL` 指向兼容 Chat Completions 和 JSON 输出的服务。仅支持 HTTPS 或本机 HTTP。密钥应仅在服务器端设置，避免写入项目文件或提交到版本库。

启用后，每轮为最多 5 条尚无解读的近一周高分内容生成中文摘要、可能影响和建议。会将对应的公开标题和摘录发送给所配置的服务，可能产生费用。用 `RADAR_AI_LIMIT` 设置每轮上限（0 至 30）。生成结果保存在 `data/summaries.json`。抽取失败或未通过格式、数字检查时保留原文。自动检查无法替代事实核验。

## 资源

站点标志与背景图为本项目制作。产品图标来自 [Lobe Icons](https://github.com/lobehub/lobe-icons)，保留了 [MIT 许可证](public/logos/LICENSE)。商标属于各自所有者。新闻条目均附有原始链接。
