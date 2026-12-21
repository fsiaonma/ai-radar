import { createHash } from 'node:crypto';
import meter from './meter.cjs';

const day = 86400000;
const chinese = (s, max = 150) =>
  typeof s === 'string' && s.length <= max && /\p{Script=Han}/u.test(s) && !/[<>\n]|https?:/i.test(s);
const key = (i) => createHash('sha256').update(JSON.stringify([i.id, i.title, i.summary])).digest('hex');
const eligible = (i) => !i.version || i.curated || /^\D*\d+\.\d+\.0$/.test(i.version);
const stages = new Set(['萌芽', '上升', '成熟', '衰退', '待观察']);

// Only original excerpts enter the research cycle. Overlay editorial copy at publication time.
export async function readings(state, cache, now, ask, snapshot) {
  const today = new Date(now).toISOString().slice(0, 10);
  const news = cache.news ??= {};
  const projects = cache.projects ??= {};
  const editions = cache.editions ??= {};
  const recent = state.items.filter(i => eligible(i) && Date.parse(i.publishedAt) > now - 7 * day);
  const issue = state.daily[0];
  const repos = state.trending?.items || [];
  async function request(task, items, background) {
    if (!ask || !items.length) return [];
    const records = items.map((i, n) => ({
      n, title: (i.title || i.name).slice(0, 110),
      text: (i.summary || i.description || '').slice(0, task === 'radar' ? 95 : 220),
    }));
    try {
      const raw = await meter.scope(task, () => ask({ task, records, background }));
      const { rows } = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      return Array.isArray(rows) ? rows.filter(Boolean) : [];
    } catch {
      console.warn(task + ' 本批未生成，保留原文或历史解读。');
      return [];
    }
  }
  if (issue?.cutoff && issue.date === today && !editions[today]) {
    const rows = await request('daily', issue.stories);
    const copy = {};
    for (const { n, title, summary, why, impact } of rows) {
      if (!Number.isInteger(n) || !issue.stories[n] || !chinese(title, 95) || !chinese(summary) || !chinese(why)) continue;
      copy[issue.stories[n].id] = { title, summary, why, ...(chinese(impact) ? { impact } : {}) };
    }
    if (Object.keys(copy).length) editions[today] = copy;
  }
  const pending = recent.filter(i => !i.curated && !chinese(i.title) && !news[key(i)])
    .sort((a,b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, 10);
  for (const { n, title, summary } of await request('news', pending)) {
    if (Number.isInteger(n) && pending[n] && chinese(title, 95) && chinese(summary))
      news[key(pending[n])] = { title, summary };
  }
  const first = repos.filter(i => !projects[i.name] && i.description).slice(0, 12);
  for (const { n, reading } of await request('trending', first)) {
    if (Number.isInteger(n) && first[n] && chinese(reading, 95)) projects[first[n].name] = reading;
  }
  if (new Date(now).getUTCDay() === 1 && cache.radar?.date !== today) {
    const sources = recent.slice(0, 15);
    const background = snapshot?.topics?.map(t => t.judgments.find(j => j.status !== 'retired')?.statement?.slice(0, 120)).filter(Boolean);
    const rows = [];
    for (const { name, stage, reason, refs } of await request('radar', sources, background)) {
      if (typeof name !== 'string' || name.length > 40 || !stages.has(stage) || !chinese(reason) ||
        !Array.isArray(refs) || !refs.length || !refs.every(n => Number.isInteger(n) && sources[n])) continue;
      rows.push({ name, stage, reason, ids: [...new Set(refs.map(n => sources[n].id))] });
    }
    if (rows.length) cache.radar = { date: today, rows: rows.slice(0, 4) };
  }
  if (cache.radar) {
    const known = new Set(state.items.map(i => i.id));
    state.radar = { ...cache.radar, rows: cache.radar.rows.filter(r => r.ids.every(id => known.has(id))) };
  }
  const live = new Set(state.items.map(key));
  for (const k in news) if (!live.has(k)) delete news[k];
  for (const d in editions) if (!state.daily.some(e => e.date === d)) delete editions[d];
  for (const i of state.items) {
    const copy = news[key(i)];
    if (copy) Object.assign(i, { originalTitle: i.title, originalSummary: i.summary, ai: true }, copy);
  }
  for (const e of state.daily) {
    if (!editions[e.date]) continue;
    for (const i of e.stories) {
      const copy = editions[e.date][i.id];
      if (copy) Object.assign(i, { originalTitle: i.title, originalSummary: i.summary }, copy);
    }
    e.headline = e.stories[0].title;
  }
  for (const chart of [state.trending, ...state.trendHistory])
    for (const i of chart?.items || []) if (projects[i.name]) i.reading = projects[i.name];
}
