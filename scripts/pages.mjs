// A failed run must not replace the last working Pages deployment.
import { cp, copyFile, mkdir, readFile, writeFile, appendFile, stat, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validHiring } from '../lib/hiring.mjs';
import { validHiringCn } from '../lib/hiring-cn.mjs';
import { validMarket } from '../lib/market.mjs';
import { runRadar, runResearch } from '../lib/run.mjs';
import { writeDailyFiles } from '../lib/daily-files.mjs';
import { loadManifest, saveManifest } from '../lib/cognition/state.mjs';
import { readings } from '../lib/readings.mjs';
import { original } from '../lib/editor.mjs';
import meter from '../lib/meter.cjs';
import {
  bootstrapCognition,
  beijingDay,
  cognitionSnapshot,
  failureReason,
  loadTopics,
  researchSummary,
  validateCognition,
  writeCognitionFiles,
} from '../lib/cognition/index.mjs';
import { validateAnalysis } from '../dist/analysis/analyst.js';
import { publicDir, defaultData } from '../lib/store.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const assets = [
  'app.js',
  'style.css',
  'reports.js',
  'reports.css',
  'cognition-view.js',
  'cognition.css',
  'share.js',
  'share.css',
  'read.js',
  'read.css',
  'index.html',
  'mark.svg',
  'art',
  'logos',
];
export async function validate(dir) {
  const object = JSON.parse(await readFile(join(dir, 'latest.json'), 'utf8'));
  const raw = await readFile(join(dir, 'snapshot.js'), 'utf8');
  if (
    !raw.startsWith('window.RADAR=') ||
    raw.includes('<') ||
    JSON.stringify(object) !== JSON.stringify(JSON.parse(raw.slice(13, -2)))
  )
    throw new Error('两种快照不一致');
  const ids = new Set();
  for (const i of object.items) {
    if (
      !/^[0-9a-f]{18}$/.test(i.id) ||
      ids.has(i.id) ||
      !i.title ||
      !Number.isFinite(Date.parse(i.publishedAt)) ||
      !i.sources.length
    )
      throw new Error('发现损坏或重复的条目。');
    ids.add(i.id);
    for (const { url } of [i, ...i.sources]) {
      const u = new URL(url);
      if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
        throw new Error('资讯地址无效。');
    }
  }
  if (!ids.size || !object.lastSuccess || !object.sources.length) throw new Error('快照为空。');
  for (const edition of object.daily) {
    const statsDate = edition.statsDate || edition.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(edition.date) || !edition.stories.length) throw new Error('日报异常');
    if (edition.market && !validMarket(edition.market, statsDate)) throw new Error('日报就业指数无效');
    if (edition.hiring && !validHiring(edition.hiring, statsDate)) throw new Error('日报招聘样本无效');
    if (edition.hiringCn && !validHiringCn(edition.hiringCn, statsDate)) throw new Error('日报国内招聘样本无效');
    if (edition.analysis) {
      const { generatedAt, ...guide } = edition.analysis;
      if (!Number.isFinite(Date.parse(generatedAt))) throw new Error('程序员指南时间无效');
      // The analyst cites the edition as published. Editions from before the editor's
      // desk were analysed from the original excerpts and translated afterwards.
      try {
        validateAnalysis(guide, edition);
      } catch {
        validateAnalysis(guide, { ...edition, stories: edition.stories.map(original) });
      }
    }
    const path = join(dir, 'news', edition.date.slice(0, 7), 'ai-news-' + edition.date + '.md');
    if (!(await stat(path)).size) throw new Error('缺少日报文件');
    // A story that says it can be read here must have its page.
    for (const story of edition.stories)
      if (story.article && !(await stat(join(dir, 'read', story.id + '.html'))).size)
        throw new Error('缺少精选解读页面');
  }
  for (const chart of [object.trending, ...object.trendHistory]) {
    if (!chart) continue;
    if (chart.lastSuccess && !chart.items.length) throw new Error('热榜为空');
    for (const item of chart.items) {
      if (item.url !== 'https://github.com/' + item.name || !Number.isSafeInteger(item.stars))
        throw new Error('热榜项目数据无效');
    }
  }
  // Research is optional for a build, but what is published must be traceable.
  let cognition;
  try {
    cognition = await readFile(join(dir, 'cognition.json'), 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (cognition) {
    const script = await readFile(join(dir, 'cognition.js'), 'utf8');
    if (
      !script.startsWith('window.RADAR_COGNITION=') ||
      script.includes('<') ||
      JSON.stringify(JSON.parse(cognition)) !== JSON.stringify(JSON.parse(script.slice(23, -2)))
    )
      throw new Error('两种认知快照不一致');
    const snapshot = validateCognition(JSON.parse(cognition));
    for (const topic of snapshot.topics)
      if (!(await stat(join(dir, 'research', topic.id + '.md'))).size) throw new Error('缺少议题研究文件');
  }
  for (const file of [...assets, 'logos/LICENSE', 'art/sea.webp'])
    if (!(await stat(join(dir, file))).size) throw new Error(file + ' 为空');
  return object;
}

async function optionalCopy(src, dst) {
  try {
    await copyFile(src, dst);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}
export async function makePages({
  offline = false,
  dir = join(root, '.radar'),
  out = join(root, 'site'),
  seed = defaultData,
  collector,
  trendingCollector,
  now = Date.now(),
  research = {},
} = {}) {
  await mkdir(dir, { recursive: true });
  await copyFile(join(seed, 'curated.json'), join(dir, 'curated.json'));
  try {
    await stat(join(dir, 'cache.json'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    if (offline) await optionalCopy(join(seed, 'cache.json'), join(dir, 'cache.json'));
    try {
      await stat(join(dir, 'cache.json'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      await optionalCopy(join(seed, 'seed.json'), join(dir, 'cache.json'));
    }
  }
  const stage = join(dir, 'site');
  await rm(stage, { recursive: true, force: true });
  await mkdir(stage);
  // No private working state, environment, API, or server files are included.
  for (const file of assets) await cp(join(publicDir, file), join(stage, file), { recursive: true });
  const cognitionDir = join(dir, 'cognition');
  await bootstrapCognition(cognitionDir, join(seed, 'cognition-seed'));
  const previous = await loadManifest(cognitionDir);
  const date = beijingDay(now);
  const ledger = previous.ledger?.date === date ? previous.ledger : { date, modules: {} };
  const cache = previous.readings || {};
  const state = await meter.run(ledger, () => runRadar({
    offline,
    dir,
    seedDir: seed,
    out: stage,
    env: {},
    collector,
    trendingCollector,
    now,
  }));
  // News first, then the Topic Agents read it. A research failure never blocks the news:
  // the site is rebuilt from the cognition that was last persisted.
  const topics = await loadTopics(research.topicsDir);
  let studied = null;
  let edited = false;
  try {
    studied = await meter.run(ledger, () => meter.scope('research', () => runResearch({
      publishReadings: async (ask) => {
        await readings(state, cache, now, ask);
        edited = true;
      },
      dir: cognitionDir,
      out: stage,
      seedDir: join(seed, 'cognition-seed'),
      // Research quotes sources verbatim, so it reads the excerpts as published.
      items: state.items.map(original),
      now,
      offline,
      ...research,
    })));
  } catch (error) {
    console.warn(
      (process.env.GITHUB_ACTIONS === 'true' ? '::warning title=议题研究::' : '') +
        '议题研究任务未完成，沿用已保存的认知状态。',
      failureReason(error),
    );
    try {
      await writeCognitionFiles(stage, await cognitionSnapshot({ dir: cognitionDir, topics, now }));
    } catch {
      console.warn('已保存的认知状态无法读取，本次只发布资讯。');
    }
  }
  if (!edited) await readings(state, cache, now);
  if (!offline) {
    const manifest = await loadManifest(cognitionDir);
    await saveManifest(cognitionDir, { ...manifest, ledger, readings: cache });
  }
  const cost = Object.entries(meter.limits).map(([name, limit]) => {
    const { input = 0, output = 0, reserved = 0 } = ledger.modules[name] || {};
    return `- ${name}：输入 ${input}，输出 ${output}，未确认预留 ${reserved}，预算 ${limit}`;
  }).join('\n');
  await writeDailyFiles(stage, state.daily);
  await writeFile(join(stage, 'snapshot.js'), 'window.RADAR=' + JSON.stringify(state).replaceAll('<', '\\u003c') + ';\n');
  const ok = state.sources.filter((s) => s.ok);
  const failed = state.sources.filter((s) => !s.ok);
  const issue = state.daily[0];
  const chart = state.trending;
  const message =
    '本轮采集 ' +
    state.received +
    ' 条，成功来源 ' +
    ok.length +
    '/' +
    state.sources.length +
    '，去重后资料库 ' +
    state.items.length +
    ' 条，其中编辑判断值得看 ' +
    state.items.filter((i) => i.worth >= 2).length +
    ' 条。\n\n' +
    (issue
      ? '今日精选 · ' +
        issue.date +
        ' · 精选 ' +
        issue.stories.length +
        ' 条，已存 ' +
        state.daily.length +
        ' 期。' +
        (issue.analysis?.career ? '已生成岗位解读。' : issue.analysis ? '已附 AI 解读。' : '本期为基础日报。') +
        (issue.analysis?.career ? '已生成分岗解读。' : '暂无 AI 就业解读。') +
        (issue.hiring ? '近 30 日海外在招样本 ' + issue.hiring.month + ' 条。' : '') +
        (issue.hiringCn ? '国内在招样本 ' + issue.hiringCn.month + ' 条。' : '') +
        (issue.market ? '招聘指数截至 ' + issue.market.dates.at(-1) + '。' : '')
      : '暂无符合日期的日报。') +
    '\n\nGitHub 热榜 · ' +
    (chart?.error
      ? '获取失败，保留上次数据。'
      : chart?.lastSuccess
        ? (chart.checkedAt === state.lastAttempt ? '本轮更新' : '沿用本小时记录') +
          ' · ' +
          chart.items.length +
          ' 个项目，采集于 ' +
          chart.lastSuccess
        : '暂无记录。');
  const researchNote = studied
    ? researchSummary(studied, topics)
    : '- 议题研究任务未完成，沿用已保存的认知状态。';
  console.log(message);
  console.log(cost);
  console.log('议题研究\n' + researchNote);
  if (
    process.env.GITHUB_STEP_SUMMARY &&
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
  ) {
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      '## AI Radar\n\n' +
        message +
        '\n\n' +
        (failed.length
          ? '未成功的来源包括 ' + failed.map((s) => s.name).join('、') + '。'
          : '所有来源响应成功。') +
        '\n\n## 议题研究\n\n' +
        researchNote +
        '\n\n## 北京时间 ' + date + ' Token 用量（总预算 ' + meter.total + '）\n\n' + cost +
        '\n',
    );
  }
  if (!offline && (!ok.length || !state.received || state.lastSuccess !== state.lastAttempt))
    throw new Error('本轮未取得有效记录，保留线上版本。');
  if (failed.length) console.warn('部分来源未响应，沿用可用历史数据。', failed.map((s) => s.id).join(', '));
  await writeFile(join(stage, 'latest.json'), JSON.stringify(state));
  await validate(stage);
  await rm(out, { recursive: true, force: true });
  await rename(stage, out);
  return state;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await makePages({ offline: process.argv.includes('--offline') });
