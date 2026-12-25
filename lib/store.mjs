import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, collect } from './feeds.mjs';
import { rank } from './rank.mjs';
import { replaceStories, updateDaily } from './daily.mjs';
import { writeDailyFiles } from './daily-files.mjs';
import { collectHiring, currentHiring, validHiring } from './hiring.mjs';
import { collectHiringCn, currentHiringCn, validHiringCn } from './hiring-cn.mjs';
import { collectMarket, employmentReading, validMarket } from './market.mjs';
import { updateTrending } from './trending.mjs';
import { editorial, judge } from './editor.mjs';
import { withArticles, writeArticles, retryable, unwritable } from './articles.mjs';
import { writeArticleFiles } from './article-files.mjs';
import { readStory } from './page-reader.mjs';
import meter from './meter.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const DAY = 86400000;
const HOUR = 3600000;
export const defaultData = join(root, 'data');
export const publicDir = join(root, 'public');
const key = (i) => [i.sourceId, i.url, i.version || '', i.publishedAt.slice(0, 10)].join('|');
// Atom can supply only the last edit date. Editing an existing release's notes
// should refresh the text, not create a new event or change its first-seen date.
const recordKey = (i) => (i.version ? [i.sourceId, i.url, i.version].join('|') : key(i));
const sig = (i) => [i.title, i.summary].join('\n');
async function read(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}
async function save(path, data) {
  const temp = path + '.' + process.pid + '.tmp';
  await mkdir(dirname(path), { recursive: true });
  await writeFile(temp, data, 'utf8');
  await rename(temp, path);
}
// GitHub annotations are public. Only expose fixed categories or an HTTP status.
function guideFailureReason(error) {
  if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599)
    return 'HTTP ' + error.status;
  switch (error?.code) {
    case 'GUIDE_UNFINISHED': return 'Agent 未完成解读';
    case 'GUIDE_JSON': return '响应不是完整的 JSON';
    case 'GUIDE_FORMAT': return '字段结构未通过校验';
    case 'GUIDE_LANGUAGE': return '缺少必填的中文内容';
    case 'GUIDE_UNSAFE': return '文本含有链接或不安全的字符';
    case 'GUIDE_LENGTH': return '文本超过长度限制';
    case 'GUIDE_REFS': return '原文引用未通过校验';
    case 'GUIDE_NUMBERS': return '数字缺少原文依据';
  }
  if (['TimeoutError', 'AgentRunAbortedError', 'AbortError'].includes(error?.name))
    return '解读超时或中止';
  return '模型调用未完成';
}

// Never project today's open jobs onto an old edition. Fetch each independent data
// source once for the current issue, with one retry for a missing report.
async function attachEmployment(cache, now, signal, hiringCollector, hiringCnCollector, marketCollector) {
  const issue = cache.daily?.[0];
  if (!issue || issue.date !== new Date(now).toISOString().slice(0, 10)) return;
  const date = issue.statsDate || issue.date;
  const attempts = cache.employmentAttempts?.date === date ? cache.employmentAttempts.count : 0;
  const checks = [
    ['hiring', currentHiring, validHiring],
    ['hiringCn', currentHiringCn, validHiringCn],
    ['market', validMarket, validMarket],
  ];
  const stale = checks.some(([key, fresh]) => issue[key] && !fresh(issue[key], date));
  if (
    (attempts >= 2 && !stale) ||
    checks.every(([key, fresh]) => issue[key] && fresh(issue[key], date)) ||
    (!hiringCollector && !hiringCnCollector && !marketCollector)
  )
    return;
  async function load(key, collectData, fresh, keep) {
    if (issue[key] && fresh(issue[key], date)) return;
    if (!collectData) {
      if (issue[key] && !keep(issue[key], date)) delete issue[key];
      return;
    }
    try {
      const result = await collectData({ date, signal, now });
      if (result && fresh(result, date)) {
        issue[key] = result;
        return;
      }
    } catch {
      signal?.throwIfAborted();
    }
    if (issue[key] && !keep(issue[key], date)) delete issue[key];
    const label =
      key === 'market' ? '就业指数' : key === 'hiringCn' ? '国内企业招聘样本' : '海外企业招聘样本';
    console.warn(label + '暂缺，保留其余日报内容。');
  }
  await Promise.all([
    load('hiring', hiringCollector, currentHiring, validHiring),
    load('hiringCn', hiringCnCollector, currentHiringCn, validHiringCn),
    load('market', marketCollector, validMarket, validMarket),
  ]);
  signal?.throwIfAborted();
  if (checks.every(([key, fresh]) => issue[key] && fresh(issue[key], date)))
    delete cache.employmentAttempts;
  else cache.employmentAttempts = { date, count: attempts + 1 };
}

// Analyze only the current issue, even when a new installation imports a week of stories.
// Persist failed attempts on the data branch so a bad response cannot trigger billing every 30 minutes.
async function attachGuide(cache, analyze, now, manual, signal) {
  const issue = cache.daily?.[0];
  // One migration of the latest legacy guide. Keep the old one intact on failure.
  if (!analyze || !issue || issue.analysis?.career) return;
  if (!manual && issue.date !== new Date(now).toISOString().slice(0, 10)) return;
  const failed = cache.guideFailures?.date === issue.date ? cache.guideFailures.count : 0;
  if (!manual && failed >= 2) {
    console.warn('本期程序员指南已达到两次尝试上限。');
    return;
  }
  try {
    const analysis = await analyze(
      { ...issue, careerRequested: true, retryGuide: failed > 0 },
      cache.daily.slice(1, 8),
    );
    signal?.throwIfAborted();
    issue.analysis = analysis;
    delete cache.guideFailures;
    console.log('程序员指南已生成', issue.date, '· 建议', analysis.actions.length, '条');
  } catch (error) {
    signal?.throwIfAborted();
    // An exhausted budget says nothing about the edition. It is retried when there is room.
    if (meter.budgetError(error, 'daily')) {
      console.warn('当日模型预算不足，本期程序员指南稍后再试。');
      return;
    }
    cache.guideFailures = { date: issue.date, count: failed + 1 };
    const reason = guideFailureReason(error);
    const prefix = process.env.GITHUB_ACTIONS === 'true' ? '::warning title=程序员指南::' : '';
    console.warn(prefix + '程序员指南生成失败，保留基础日报。', reason, '累计失败', failed + 1, '次');
  }
}

export async function build({
  task = 'collect-news',
  signal,
  analyze,
  edit,
  compose,
  offline = false,
  dir = defaultData,
  seedDir = dir,
  out = publicDir,
  collector = collect,
  hiringCollector = collector === collect ? collectHiring : null,
  hiringCnCollector = collector === collect ? collectHiringCn : null,
  marketCollector = collector === collect ? collectMarket : null,
  trendingCollector = collector === collect ? updateTrending : null,
  pageReader = collector === collect ? readStory : null,
  env = process.env,
  now = Date.now(),
} = {}) {
  const started = Date.now();
  const curated = (await read(join(dir, 'curated.json'), [])).map((i) => ({ ...i, curated: true }));
  const cache =
    (await read(join(dir, 'cache.json'))) ?? (await read(join(dir, 'seed.json'), { items: [], status: [] }));
  // Bootstrap an empty/legacy archive with a real earlier observation only
  // while that observation still belongs to the rolling 24-hour window.
  if (!cache.trending) {
    const seed = await read(join(seedDir, 'trending-seed.json'), null);
    const age = now - Date.parse(seed?.lastSuccess);
    if (age >= 0 && age < DAY) cache.trending = seed;
  }
  const enrichments = await read(join(dir, 'summaries.json'), {});
  const catalog = new Map(SOURCES.map((s) => [s.id, s]));
  const lookup = new Map(cache.status.map((s) => [s.id, s]));
  const refreshNews = !offline && task === 'collect-news';
  const refreshDaily = !offline && task === 'daily-report';
  async function refreshChart() {
    const last = Date.parse(cache.trending?.lastSuccess);
    if (!trendingCollector || Math.floor(last / HOUR) >= Math.floor(now / HOUR)) return;
    const chart = await trendingCollector({ previous: cache.trending, now, signal });
    if (!chart) return;
    if (!chart.error && cache.trending?.lastSuccess) {
      const old = { ...cache.trending, checkedAt: cache.trending.lastSuccess, error: null };
      cache.trendHistory = [old, ...(cache.trendHistory || [])]
        .filter((s) => now - Date.parse(s.lastSuccess) < DAY)
        .slice(0, 23);
    }
    cache.trending = chart;
  }
  if (!offline && task === 'github-trending') await refreshChart();
  if (refreshNews) {
    const records = new Map();
    function remember(item) {
      const id = recordKey(item);
      const previous = records.get(id);
      if (previous) {
        item.firstSeenAt = previous.firstSeenAt || item.firstSeenAt;
        if (item.version && previous.publishedAt < item.publishedAt) item.publishedAt = previous.publishedAt;
      }
      records.set(id, item);
    }
    // Replay the newest-first cache from oldest to newest to merge legacy duplicates.
    for (const item of cache.items.toReversed()) if (catalog.has(item.sourceId)) remember(item);
    const [{ items, status }] = await Promise.all([collector({ signal }), refreshChart()]);
    signal?.throwIfAborted();
    const checked = new Date(now).toISOString();
    for (const row of status) {
      lookup.set(row.id, {
        ...row,
        lastSuccess: row.ok ? checked : lookup.get(row.id)?.lastSuccess || null,
      });
    }
    for (const raw of items) {
      const source = catalog.get(raw.sourceId);
      if (!source || !raw.publishedAt || !raw.url) continue;
      remember({
        ...raw,
        sourceName: source.name,
        category: source.category,
        kind: source.kind,
        firstSeenAt: checked,
      });
    }
    cache.lastAttempt = checked;
    cache.received = items.length;
    if (items.length) cache.lastSuccess = checked;
    cache.status = [...lookup.values()];
    // Keep the last 30 days plus each source's most recent release in case a project seldom updates.
    const sorted = [...records.values()].sort(
      (a, b) => b.publishedAt.localeCompare(a.publishedAt) || recordKey(a).localeCompare(recordKey(b)),
    );
    const unrepresented = new Set(sorted.map((i) => i.sourceId));
    cache.items = [];
    for (const i of sorted) {
      // Reserve a slot for every quieter project even when the 5000-row cap is reached.
      const newest = unrepresented.delete(i.sourceId);
      const hasRoom = cache.items.length + unrepresented.size < 5000;
      if (newest || (hasRoom && Date.parse(i.publishedAt) > now - 30 * DAY)) {
        cache.items.push(i);
      }
    }
  }
  const hasAI = !!(env.RADAR_API_KEY && env.RADAR_MODEL);
  const current = [
    ...curated,
    ...cache.items.map((i) => (/^点击查看原文[>＞]*$/.test(i.summary) ? { ...i, summary: '' } : i)),
  ];
  if (refreshNews && hasAI) {
    const budget = Math.min(30, Math.max(0, Math.floor(Number(env.RADAR_AI_LIMIT ?? 5) || 0)));
    const shortlist = rank(current, { now })
      .filter(
        (i) =>
          !i.curated &&
          i.summary &&
          now - Date.parse(i.publishedAt) < 7 * DAY &&
          enrichments[key(i)]?.sig !== sig(i),
      )
      .slice(0, budget);
    const { enrich } = await import('./enrich.mjs');
    const results = await enrich(shortlist, { env });
    for (const [n, r] of results.entries()) {
      if (!r.ai) continue;
      const { title, summary, impact, action, originalTitle, originalSummary } = r;
      enrichments[key(shortlist[n])] = {
        sig: sig(shortlist[n]),
        fields: { title, summary, impact, action, originalTitle, originalSummary, ai: true },
      };
    }
    const allowed = new Set(cache.items.map(key));
    for (const k in enrichments) if (!allowed.has(k)) delete enrichments[k];
    signal?.throwIfAborted();
    await save(join(dir, 'summaries.json'), JSON.stringify(enrichments));
  }
  const items = rank(current, { now }).map((i) => {
    const match = enrichments[key(i)];
    return !i.curated && match?.sig === sig(i) ? { ...i, ...match.fields } : i;
  });
  // The editor reads what is new before the edition is picked from it.
  if (refreshNews && cache.received) {
    await judge({ items, cache, now, ask: edit });
    signal?.throwIfAborted();
  }
  const published = editorial(items, cache.judgments);
  const sources = SOURCES.map(({ id, name, url, category, kind }) => ({
    id,
    name,
    url,
    category,
    kind,
    ...lookup.get(id),
  }));
  signal?.throwIfAborted();
  if ((refreshNews && cache.received) || (refreshDaily && cache.lastSuccess)) {
    const cutoff = refreshDaily ? Math.min(now, Date.parse(cache.lastSuccess)) : now;
    cache.daily = updateDaily({ items: published, previous: cache.daily, now: cutoff });
    if (refreshNews) await attachEmployment(cache, now, signal, hiringCollector, hiringCnCollector, marketCollector);
    await attachGuide(cache, analyze, now, refreshDaily, signal);
    // The picks are read in full last, so a slow page never delays the edition itself.
    if (refreshNews) {
      // An article takes about half a minute and an edition has up to twenty. This job is stopped
      // after 18 minutes, so writing ends well before; what is missing is written by the next run.
      const until = started + 13 * 60_000;
      let written = 0;
      // A few rounds, so that a pick which cannot be written up is replaced in the same run.
      for (let round = 0; round < 6 && Date.now() <= until; round++) {
        written += await writeArticles({ cache, now, write: compose, readPage: pageReader, signal, perRun: 20, until });
        const issue = cache.daily?.[0];
        const next = replaceStories(issue, published, (id) => unwritable(cache.articles, id));
        if (next) cache.daily[0] = next;
        else if (!issue?.stories.some((s) => retryable(cache.articles, s.id))) break;
      }
      if (written) console.log('精选解读已生成', written, '篇');
      signal?.throwIfAborted();
    }
  }
  // A fresh offline clone may have only the seed archive. Don't date its reports
  // beyond the last actual collection, or persist them over future online editions.
  const daily = cache.daily || updateDaily({ items: published, now: Date.parse(cache.lastSuccess) || now });
  const times = new Map(published.map((i) => [i.id, i.publishedAt]));
  const dated = daily.map((issue) => ({
    ...issue,
    stories: issue.stories.map((s) =>
      s.publishedAt || !times.has(s.id) ? s : { ...s, publishedAt: times.get(s.id) },
    ),
  }));
  const state = {
    lastAttempt: cache.lastAttempt,
    lastSuccess: cache.lastSuccess,
    received: cache.received,
    sources,
    items: published,
    daily: withArticles(dated, cache.articles).map((issue) => {
      const reading = employmentReading(issue);
      return reading ? { ...issue, employmentReading: reading } : issue;
    }),
    trending: cache.trending || null,
    trendHistory: cache.trendHistory || [],
  };
  signal?.throwIfAborted();
  await writeDailyFiles(out, state.daily);
  await writeArticleFiles(out, dated, cache.articles);
  if (!offline) await save(join(dir, 'cache.json'), JSON.stringify(cache));
  // Plain script works when the reader is opened directly from disk as well as over HTTP.
  await save(
    join(out, 'snapshot.js'),
    'window.RADAR=' + JSON.stringify(state).replaceAll('<', '\\u003c') + ';\n',
  );
  return state;
}
