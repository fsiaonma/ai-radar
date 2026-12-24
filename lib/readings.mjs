import meter from './meter.cjs';

const chinese = (s, max = 150) =>
  typeof s === 'string' && s.length <= max && /\p{Script=Han}/u.test(s) && !/[<>\n]|https?:/i.test(s);

// One line per trending project, saying who it is for. Written once and reused across runs.
// News copy and verdicts come from the editor in lib/editor.mjs.
export async function readings(state, cache, now, ask) {
  const projects = cache.projects ??= {};
  // Caches of modules that no longer exist are dropped from the saved state.
  for (const key of Object.keys(cache)) if (key !== 'projects') delete cache[key];
  const repos = state.trending?.items || [];
  const first = repos.filter(i => !projects[i.name] && i.description).slice(0, 12);
  if (ask && first.length) {
    const records = first.map((i, n) => ({ n, title: i.name.slice(0, 110), text: i.description.slice(0, 220) }));
    try {
      const raw = await meter.scope('trending', () => ask({ task: 'trending', records }));
      const { rows } = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      for (const { n, reading } of Array.isArray(rows) ? rows.filter(Boolean) : [])
        if (Number.isInteger(n) && first[n] && chinese(reading, 95)) projects[first[n].name] = reading;
    } catch {
      console.warn('trending 本批未生成，保留历史解读。');
    }
  }
  for (const chart of [state.trending, ...state.trendHistory])
    for (const i of chart?.items || []) if (projects[i.name]) i.reading = projects[i.name];
}
