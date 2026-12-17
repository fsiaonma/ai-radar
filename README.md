# AI Radar

[资讯首页](https://fsiaonma.github.io/ai-radar/) · [AI 行业日报](https://fsiaonma.github.io/ai-radar/#daily) · [GitHub 开源热榜](https://fsiaonma.github.io/ai-radar/#trending) · [采集和发布记录](https://github.com/fsiaonma/ai-radar/actions/workflows/update-news.yml) · [最新数据 JSON](https://fsiaonma.github.io/ai-radar/latest.json)

AI Radar 是基于 [Elpis](https://github.com/fsiaonma/elpis) 的中文 AI 资讯站，面向开发者，尤其是正在转向 AI 应用开发的程序员。Elpis Job 负责采集、出刊和热榜更新。行业分析师 Agent 根据当期报道提出小范围实验，给出验收方法和原文引用。

## 首次运行

需要 Node.js 22.12 或更高版本。当前分支使用 Elpis 新增的 Job 入口。请让两个仓库在同一父目录下，名称分别为 `elpis` 和 `ai-radar`。在包含 AI Radar 的父目录执行以下命令。已有 Elpis 仓库时，先确认其包含 [Job 实现](https://github.com/fsiaonma/elpis/commit/c9a9ffa008c8bbe6f5b66511fbfe6af4a94c51aa)，跳过克隆步骤。

```sh
git clone -b feat/headless-jobs https://github.com/fsiaonma/elpis.git elpis
cd elpis
npm ci --ignore-scripts
npm run build
cd ../ai-radar
npm ci
npm start
```

`file:../elpis` 让 npm 在本项目内创建链接，改动框架后在 Elpis 目录重新构建即可。该链接无需全局 `npm link`。工作流按固定的 Elpis 提交构建，详见 [部署说明](DEPLOY.md)。

## Elpis Job 和程序员指南

| 任务 | 实际作用 |
|---|---|
| [collect-news](app/jobs/collect-news.job.ts) | 聚合资讯，检查当小时热榜，生成到期日报和程序员指南 |
| [daily-report](app/jobs/daily-report.job.ts) | 只读已采集的素材，生成或补全最近一期日报，不重新抓取来源 |
| [github-trending](app/jobs/github-trending.job.ts) | 单独检查热榜，有本小时的成功记录时直接复用 |

本地定时器、命令行和 Pages 构建通过 [runRadar](lib/run.mjs) 调用同一个 [RadarService](app/modules/radar/radar.service.ts)。Elpis 自动发现编译后的任务、业务模块、Agent 和 Skill。任务运行无需启动 Web 服务。浏览器读取静态结果，保留搜索、收藏和历史日报。

[行业分析师](app/agents/industry-analyst.agent.ts) 只接收入选资讯的标题、来源和摘录。它可以调用 [read_history](app/skills/read-history.skill.ts)，查看前七期的标题和首条建议，减少重复。生成的一至三条建议写明适用人群、动手步骤和验收标准。[校验器](app/analysis/analyst.ts) 检查字段、长度、原文编号和数字。网页与 Markdown 共享同一份 `daily[].analysis`，链接按本期真实资讯 ID 解析。引用和结构校验无法保证模型对原文的理解完全准确。

默认关闭模型调用。若已配置百炼北京地域的 `DASHSCOPE_API_KEY`，可在本机采集后用以下方式仅为一次命令启用 [千问兼容接口](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)。

```sh
npm run collect
RADAR_DAILY_API_KEY="$DASHSCOPE_API_KEY" npm run daily
```

也可在需要自动解读的进程中设置 `RADAR_DAILY_API_KEY`。该配置独立于单条资讯摘要。默认使用 `qwen-plus`，会发送上述公开资料，可能产生模型费用。每期成功后复用结果，首轮回填只分析当期。模型超时、认证失败或结果无效时，先发基础日报，下轮自动补试一次。排除故障后可用 `npm run daily` 手动重试未成功的最新一期。离线构建和热榜任务不会调用模型。运行记录位于本机 `.elpis/`，不会打包到网站。

## GitHub Pages 云端模式

[部署与验证指南](DEPLOY.md) · [GitHub Actions 工作流](.github/workflows/update-news.yml)

GitHub Actions 计划在每小时第 17 和 47 分钟采集资讯，去重后将变化保存在独立的 `radar-data` 分支，校验成功再发布静态站。任务在云端运行，本机可以关机。在线阅读器提供检查更新、搜索、收藏、关注和技术雷达。定时运行可能延迟，日报和热榜共用这条工作流。

## 日报和热榜

- **AI 行业日报** 在北京时间每天 08:00 后的首轮成功采集中，按前一日的北京时间自然日生成。首次从现有数据回填最近 7 天，以主题、来源多样性和推荐分选出最多 8 条，保留 30 期。日期表示资讯所属日。点击标题看原文，选择日期可回看和下载当期 Markdown。已出刊的选题保持不变。缺少中文解读时沿用原文，没有合适条目时跳过出刊。
- **开源热榜** 每个自然小时首次运行读取 [GitHub Trending 日榜](https://github.com/trending?since=daily)，最多保留最近 24 小时的 24 次成功记录。上次采集失败时保留原榜并在下一轮重试，缺失的小时不补造数据。首页和最新榜单的默认视图置顶 [Elpis](https://github.com/fsiaonma/elpis)，仅在项目实际入榜时显示排名与星标。筛选、手动排序和历史榜单沿用原始数据。排名与今日新增星标取自 GitHub，较上次的变化为两次成功采集时的总星标差，首次出现时显示「—」。AI 筛选基于项目名和简介关键词，可能有误差。
- 通过 `#daily/YYYY-MM-DD` 可以直达某一期，静态文件存放于 `news/YYYY-MM/ai-news-YYYY-MM-DD.md`。[Markdown 索引](https://fsiaonma.github.io/ai-radar/news/index.md)包含所有可下载的期数。最新 JSON 里的 `daily`、`trending` 和 `trendHistory` 分别对应日报、最近一次榜单和先前采集的榜单。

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
| `npm run trending` | 按自然小时单独更新热榜 |
| `npm run pages:offline` | 使用本地归档生成 `site/`，优先使用 `.radar/cache.json` |
| `npm run build` | 仅根据已有缓存重建静态快照 |
| `npm test` | 运行不访问网络的测试 |

运行服务时请使用网页上的更新按钮，避免同时运行第二个采集进程。重启时如果上一次检查距今不足 30 分钟，服务会等到下一次应采集的时刻。手动更新之间至少间隔 1 分钟。

## 使用

- 首页按推荐分展示资讯，顶部精选优先呈现近期中文解读。点击正文查看影响、建议和原始链接。没有解读的条目保留来源摘录或仅提供标题与原文。按 / 搜索。
- 点击「信息源」可查看每个来源上次响应的状态和记录数，关注感兴趣的来源，再到首页的「全部内容」菜单切换为「已关注」或「上次访问后新增」。新条目以首次收录时间为准。书签、已读记录和主题只保存在当前浏览器。
- 「技术雷达」统计当前资料库里关键词按日出现的文章数，使用北京时间，包含当日。点击话题可查看同一时间范围内的文章。统计窗口包含未完整采集的日期，因此只适合观察本站资料，不能推断全网热度。
- GitHub 版本流只提供更新时间时，将其用作排序时间。其他来源如果只标记日期，则以来源日期为准。发布信息、研究主张和编辑建议应以原始链接为准。

## 数据路径

- `lib/feeds.mjs` 配置 50 个信息源。通过 RSS、Atom、GitHub 发布记录或官方日志获取，每源每次最多保留 18 条合格记录，默认 6 个并发、10 秒超时。仅收集可解析的时间及 HTTP(S) 原文。来源响应成功可能仍无符合条件的条目。
- `data/cache.json` 保存来源状态和已采集记录。保留近 90 天及各来源最近发布的记录，总量上限 5000。某个来源出错会保留历史数据。
- `data/curated.json` 是随项目交付的 32 条中文精选，包含来源、原文日期、影响与建议。可以继续追加条目并运行离线构建。精选不随普通缓存过期。
- `lib/rank.mjs` 基于规范化 URL、明确产品版本及同日同标题合并内容，优先保留精选。规则可能漏掉不同媒体对同一事件的改写。推荐分考虑实用性、来源、变化程度、时效、证据，并降低旧消息和小补丁的排序。
- `public/snapshot.js` 是供页面读取的合并结果。采集成功时间和采集尝试时间分开记录。不要在一个浏览器页面同时打开多份手动采集任务。
- `server.mjs` 提供只读资讯接口 `GET /api/news`、状态接口 `GET /api/status` 和仅限同源的刷新接口 `POST /api/refresh`。此服务仅用于本机。云端模式只部署静态文件，不需要运行此服务。

## 可选的中文 AI 摘要

默认关闭，普通采集不需要密钥。可在服务器的环境变量中设置 `RADAR_API_KEY` 和 `RADAR_MODEL` 后重新启动。默认兼容地址为 `https://api.openai.com/v1`，也可以设置 `RADAR_BASE_URL` 指向兼容 Chat Completions 和 JSON 输出的服务。仅支持 HTTPS 或本机 HTTP。密钥应仅在服务器端设置，避免写入项目文件或提交到版本库。

启用后，每轮为最多 5 条尚无解读的近一周高分内容生成中文摘要、可能影响和建议。会将对应的公开标题和摘录发送给所配置的服务，可能产生费用。用 `RADAR_AI_LIMIT` 设置每轮上限（0 至 30）。生成结果保存在 `data/summaries.json`。抽取失败或未通过格式、数字检查时保留原文。自动检查无法替代事实核验。

## 资源

站点标志与背景图为本项目制作。产品图标来自 [Lobe Icons](https://github.com/lobehub/lobe-icons)，保留了 [MIT 许可证](public/logos/LICENSE)。商标属于各自所有者。新闻条目均附有原始链接。
