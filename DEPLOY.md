# 部署 AI Radar

工作流为独立的 GitHub 项目站点设计。新建公开仓库意味着网站、源码、资讯归档和认知状态均可公开访问。勿放入令牌、私有订阅地址、个人资料或内部文档。原来的日报项目无需任何改动。

## 首次启用

1. 在有仓库管理权限的个人或组织账号下创建一个名为 `elpis-radar` 的空仓库，默认分支为 `main`。不勾选 README 等初始化文件。
2. 将完整源码推到新仓库。保留隐藏目录 `.github`，工作流位于 [update-news.yml](.github/workflows/update-news.yml)。如果从 ZIP 开始，可在解压后含有 `package.json` 的目录使用下方命令。把 `OWNER` 替换为仓库所有者。
3. 在仓库设置中的 **Pages → Build and deployment → Source** 选择 **GitHub Actions**。检查组织策略允许使用 GitHub 官方 Actions、写入数据分支和部署 Pages。不要选用从分支直接发布 HTML 的模式。
4. 在 **Actions → AI Radar** 查看首次运行。如果首次推送时尚未启用 Pages，启用后再使用 **Run workflow** 选择 `main`。成功后打开部署任务提供的地址，通常为 `https://OWNER.github.io/elpis-radar/`。
5. 在「信息源」页确认最近成功时间和来源计数。网页的「检查更新」读取云端已经发布的数据。仓库管理员可在 Actions 手动发起新的一轮采集。

```sh
git init -b main
git add .github .gitignore README.md README.zh-CN.md DEPLOY.md docs package.json package-lock.json app config/config.default.js config/research.json config/research-input.json config/topics tsconfig.json data/curated.json data/seed.json data/trending-seed.json data/cognition-seed lib public scripts server.mjs update.mjs test '启动 AI Radar.command'
git commit -m "Set up AI Radar and scheduled Pages deployment"
git remote add origin git@github.com:OWNER/elpis-radar.git
git push -u origin main
```

如果打开的是已经初始化并包含首次提交的工作目录，只需从添加远程仓库开始。不要把原有日报仓库设置为发布目标。

## Elpis 与模型配置

工作流检出 AI Radar，在仓库根目录执行 `npm ci`，从 npm 安装锁定的 [Elpis 2.1.5](https://www.npmjs.com/package/@fsiaonma/elpis/v/2.1.5)，然后编译并测试本站。升级框架时，先确认新版本已发布，再执行 `npm install --save-exact @fsiaonma/elpis@版本号`，通过测试后一起提交 `package.json` 和 `package-lock.json`。只有 `main` 上的工作流允许写入数据分支和发布 Pages。

要生成就业解读和程序员指南，在 AI Radar 仓库的 **Settings → Secrets and variables → Actions** 新建仓库密钥 `DASHSCOPE_API_KEY`。使用可访问 [北京地域千问接口](https://help.aliyun.com/zh/model-studio/base-url) 的密钥。只有采集步骤将它映射为 `RADAR_DAILY_API_KEY`。没有密钥也能采集并发布基础日报及就业图表。

- 每期成功一次后复用。失败次数随 `cache.json` 保存，定时任务最多尝试两次。单次分析最多两轮模型规划，包括可选的历史查询，分析超时为 180 秒。
- 解读中若只有部分建议或可选的观望说明不合格，系统保留能独立通过校验的建议，并重新校验整期解读。总结、就业报告、原文引用或所有建议未通过校验时，保留基础日报、可用的图表和上次有效解读。Actions 的警告会标明错误类型或接口状态码，不包含模型原始回复。
- `dist/` 存放编译后的 Job、模块、Agent 与 Skill，其中 `dist/agents/topics/` 由议题配置生成。上传目录为 `site/`，仅含允许公开的资源和数据。模型配置、Trace、运行日志和本机缓存均不在其中。
- `npm run collect` 和 `npm run daily` 共享 `data/cache.json`。Pages 命令独立使用 `.radar/cache.json`。两处缓存分别计算是否已解读，线上与本机不会自动相互覆盖。
- 就业样本与市场指数在当前期首次采集时抓取，成功后随日报归档。单项缺失时下轮补试一次。升级时仅对当前期缺少就业分析的旧指南尝试补充，不批量改写历史。部署后查看工作流摘要、`latest.json` 的 `daily[0].analysis.career`、`hiring` 和 `market`，并对照网页与下载文件。

## 议题研究

Topic Agent 的研究与采集在同一条工作流中运行，步骤顺序是：恢复 `radar-data`，恢复 `radar-cognition`，采集并研究，保存两个分支，发布 Pages。

- **密钥** 研究步骤读取 `RADAR_RESEARCH_API_KEY`，取自仓库密钥 `RADAR_RESEARCH_API_KEY`，只有未指定自定义服务地址时才回退到 `DASHSCOPE_API_KEY`。两者都没有时不调用模型，网站继续展示上次保存的认知。
- **模型** 默认是百炼北京地域的 `qwen-plus`。要换服务，在 **Settings → Secrets and variables → Actions → Variables** 新建 `RADAR_RESEARCH_BASE_URL` 和 `RADAR_RESEARCH_MODEL`，服务需兼容 Chat Completions 和工具调用。密钥只放在 Secrets 里。
- **首次运行** `radar-cognition` 分支不存在时，从仓库里的 `data/cognition-seed/` 开始，之后每次运行都从分支恢复。想从空白开始可以删除该目录。
- **节奏与费用** 每次运行最多研究 2 个到期议题。按重要新资讯、人工输入或周一复查触发。研究预算每天 10 万 Token；Pages 全部模块合计预算 20 万，详见 README。
- **失败时** 单个议题研究失败只影响该议题当轮，认知保持不变，Actions 中出现一条只含失败类别的警告。整个研究任务异常时，网站用已保存的认知照常发布资讯。保存认知分支失败时工作流失败，上一版网站继续可用，下一轮从分支上的状态重做。
- **查看结果** 每次运行的 Summary 列出各议题的结果和当日 Token 用量。`radar-cognition` 分支的提交历史是认知的版本记录，可以用 `git show radar-cognition~1:topics/ai-coding/state.json` 查看任一旧版本。
- **回滚** 认知分支只接受快进推送。需要回到旧版本时，由仓库管理员把分支重置到目标提交后再强制推送，工作流自身不会这样做。

## 自动运行

- 每小时整点与半点计划执行，推送到 `main` 或手动触发也会运行。定时任务在突发高负载时可能延迟或未执行。公开仓库若 60 天没有活动，GitHub 可能停用定时工作流，需要在 Actions 中重新启用。
- 工作流使用 Node.js 22 和 GitHub 自动提供的仓库令牌。模型解读按上述配置启用。中文精选保存在 `data/curated.json`，普通来源持续更新原始标题与摘录。
- 每轮先运行测试。首次采集从 `data/seed.json` 加载初始资料。之后从独立的 `radar-data` 分支恢复唯一文件 `cache.json`。当文章、采集状态、日报或榜单有变化时追加提交。此分支不触发主分支部署工作流。旧版归档自动兼容，首次运行时仅在 24 小时内使用 `data/trending-seed.json` 中的真实采样作对比。
- 工作流在每小时的首轮读取 GitHub Trending，失败后在下一轮重试。北京时间每天 08:00 后首次成功采集会生成过去 24 小时的今日精选（截止 08:00，不含截止时刻），并在 `site/news/` 发布 Markdown。若任务延迟，下一次正常运行可从已有文章补齐漏发的日报。每次运行的 Summary 里会列出本期日报和热榜更新时间。可在 Actions 搜索框输入 `event:schedule` 核对定时触发记录。
- 部分来源失败时保留旧记录。若全部失败、没有任何有效输入、归档无法恢复或成品校验失败，则工作流失败，上一版站点继续可用。可先查看 Actions 运行摘要与失败步骤。数据分支只允许正常向前提交，不覆盖已有其他文件的分支。
- 线上只发布 `site/` 中的静态文件，不对外开放采集 API。浏览器在打开时和页面可见期间约每五分钟读取同一目录的 `latest.json`。读取失败会保留现有快照。关注和收藏由每个浏览器单独保存。
- 资料库以近 90 天、每源最近记录和总量 5000 条为保留策略。Git 历史仍包含之前发布过的采集记录。

## 本地验证

在项目根目录执行 `npm ci` 安装依赖。

```sh
npm test
npm run pages:offline
npm run pages
```

`pages:offline` 用已有归档生成静态站。后者真实访问公开来源，写入本地 `.radar/` 和 `site/`，不会推送 Git。使用本机 Node 服务时运行 `npm start`。Git 克隆后第一次直接打开 HTML 前先运行 `npm run build` 生成本机快照。

参考 [GitHub Pages 发布方式](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)、[自定义工作流](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) 和 [定时任务限制](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)。
