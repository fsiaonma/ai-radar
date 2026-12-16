import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, collect } from './feeds.mjs';
import { rank } from './rank.mjs';
import { updateDaily } from './daily.mjs';
import { writeDailyFiles } from './daily-files.mjs';
import { updateTrending } from './trending.mjs';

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
export async function build({
  offline = false,
  dir = defaultData,
  seedDir = dir,
  out = publicDir,
  collector = collect,
  trendingCollector = collector === collect ? updateTrending : null,
  env = process.env,
  now = Date.now(),
} = {}) {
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
  if (!offline) {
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
    // Use clock hours, not elapsed time since the previous check. A late Actions
    // run (e.g. 09:41) must not skip the next hour's 10:17 observation.
    const lastChart = Date.parse(cache.trending?.lastSuccess);
    const due = !Number.isFinite(lastChart) || Math.floor(lastChart / HOUR) < Math.floor(now / HOUR);
    const [{ items, status }, chart] = await Promise.all([
      collector(),
      due && trendingCollector ? trendingCollector({ previous: cache.trending, now }) : null,
    ]);
    if (chart) {
      if (!chart.error && cache.trending?.lastSuccess) {
        // Only successful snapshots are navigable. Never count a failed request as a sample.
        const old = { ...cache.trending, checkedAt: cache.trending.lastSuccess, error: null };
        cache.trendHistory = [old, ...(cache.trendHistory || [])]
          .filter((s) => now - Date.parse(s.lastSuccess) < DAY)
          .slice(0, 23);
      }
      cache.trending = chart;
    }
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
    // Keep the last 90 days plus each source's most recent release in case a project seldom updates.
    const sorted = [...records.values()].sort(
      (a, b) => b.publishedAt.localeCompare(a.publishedAt) || recordKey(a).localeCompare(recordKey(b)),
    );
    const unrepresented = new Set(sorted.map((i) => i.sourceId));
    cache.items = [];
    for (const i of sorted) {
      // Reserve a slot for every quieter project even when the 5000-row cap is reached.
      const newest = unrepresented.delete(i.sourceId);
      const hasRoom = cache.items.length + unrepresented.size < 5000;
      if (newest || (hasRoom && Date.parse(i.publishedAt) > now - 90 * DAY)) {
        cache.items.push(i);
      }
    }
  }
  const hasAI = !!(env.RADAR_API_KEY && env.RADAR_MODEL);
  const current = [
    ...curated,
    ...cache.items.map((i) => (/^点击查看原文[>＞]*$/.test(i.summary) ? { ...i, summary: '' } : i)),
  ];
  if (!offline && hasAI) {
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
    await save(join(dir, 'summaries.json'), JSON.stringify(enrichments));
  }
  const items = rank(current, { now }).map((i) => {
    const match = enrichments[key(i)];
    return !i.curated && match?.sig === sig(i) ? { ...i, ...match.fields } : i;
  });
  const sources = SOURCES.map(({ id, name, url, category, kind }) => ({
    id,
    name,
    url,
    category,
    kind,
    ...lookup.get(id),
  }));
  if (!offline && cache.received) {
    cache.daily = updateDaily({ items, previous: cache.daily, now });
  }
  // A fresh offline clone may have only the seed archive. Don't date its reports
  // beyond the last actual collection, or persist them over future online editions.
  const daily = cache.daily || updateDaily({ items, now: Date.parse(cache.lastSuccess) || now });
  const state = {
    lastAttempt: cache.lastAttempt,
    lastSuccess: cache.lastSuccess,
    received: cache.received,
    sources,
    items,
    daily,
    trending: cache.trending || null,
    trendHistory: cache.trendHistory || [],
  };
  await writeDailyFiles(out, daily);
  if (!offline) await save(join(dir, 'cache.json'), JSON.stringify(cache));
  // Plain script works when the reader is opened directly from disk as well as over HTTP.
  await save(
    join(out, 'snapshot.js'),
    'window.RADAR=' + JSON.stringify(state).replaceAll('<', '\\u003c') + ';\n',
  );
  return state;
}
