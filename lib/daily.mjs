// Editions use their publication date. The Beijing 08:00
// cut-off coincides with UTC midnight, independent of the runner's timezone.
const DAY = 86_400_000;
const dateOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const chinese = (text) => /\p{Script=Han}/u.test(text);
const uniqueSources = (rows) => new Set(rows.map((row) => row.sourceId)).size;

function excerpt(row) {
  // Omit changelog scaffolding and contributor signatures from release feeds.
  let text = (row.summary || '')
    .split(/\s+(?:Signed-off-by|Co-authored-by|Assisted-by|Attestations|Full Changelog):/i)[0]
    .replace(/^点击查看原文[>＞]*$/, '')
    .trim();
  if (row.version) {
    text = text
      .replace(/^(?:\d+\.\d+\.\d+ \(\d{4}-\d\d-\d\d\)\s*)?(?:Highlights|Features)\s+/i, '')
      .replace(/^Changelog for \S+\s+/i, '')
      .split(/\s+(?=(?:feat|fix|chore|ci|docs|refactor|api|test)(?:\([\w.-]+\))?:\s)/i)
      .filter((line) => !/^(?:chore|ci|docs|test)(?:\([\w.-]+\))?:/i.test(line))
      .slice(0, 2)
      .join(' · ');
  }
  const limit = chinese(text) ? 120 : 200;
  if (text.length <= limit) return text;
  const part = [...text].slice(0, limit - 1).join('');
  const end = Math.max(part.lastIndexOf('。'), part.lastIndexOf('. '), part.lastIndexOf('！'));
  if (end >= 30) return part.slice(0, end + 1);
  return part.replace(/\s+\S{1,22}$/u, '').replace(/[\s,，、。]+$/u, '') + '…';
}

function story(row) {
  const { id, category, title, url, sourceId, sourceName } = row;
  const release =
    row.version &&
    title.match(/^([\w. -]+?)(?: Release)?(?: |@|==)(v?\d+\.\d+\.\d+)(?: \(\d{4}-\d\d-\d\d\))?$/i);
  const summary = excerpt(row);
  return {
    id,
    category,
    sourceId,
    sourceName,
    url,
    title: release ? release[1] + ' 发布 ' + release[2] : title,
    ...(row.impact ? { impact: row.impact } : {}),
    ...(row.why ? { why: row.why } : {}),
    summary: summary === title ? '' : summary,
  };
}

function pick(rows) {
  // Retain the site's relevance signal while keeping patch trains and a single
  // provider's reposts from displacing the coverage of other topics.
  const ranked = rows
    .filter((r) => !r.version || r.curated || /(?:^|v)\d+\.\d+\.0$/.test(r.version))
    .filter((r) => !/^(?:chore|bump|docs|ci)(?:\(|:)|^llama\.cpp b\d+\b/i.test(r.title))
    .map((row) => ({
      row,
      weight:
        (row.score || 0) +
        (row.curated ? 8 : 0) +
        (chinese(row.title) ? 5 : 0) +
        (row.summary ? 3 : 0) -
        (row.version && !row.curated ? 5 : 0),
    }));
  const selected = [];
  const categories = new Set();
  const sources = new Map();
  // For quiet days allow a third non-release story, only to fill a short issue.
  const maxPerSource = uniqueSources(ranked.map(({ row }) => row)) < 6 ? 3 : 2;
  while (ranked.length && selected.length < 8) {
    let index = -1;
    let best = -Infinity;
    for (const [i, { row, weight }] of ranked.entries()) {
      const count = sources.get(row.sourceId) || 0;
      if (count >= maxPerSource || (count && (row.version || selected.length >= 6))) continue;
      const priority = weight + (categories.has(row.category) ? 0 : 18) - count * 22;
      if (priority > best) {
        best = priority;
        index = i;
      }
    }
    if (index < 0) break;
    const [{ row }] = ranked.splice(index, 1);
    selected.push(story(row));
    categories.add(row.category);
    sources.set(row.sourceId, (sources.get(row.sourceId) || 0) + 1);
  }
  return selected;
}

function overview(rows, stories) {
  // Count evidence in this edition, not an inferred trend across the industry.
  const topics = ['Agent', '多模态', 'Gemini', 'Codex', 'Claude Code', 'DeepSeek', 'MCP', 'API', '成本'];
  const [main] = topics
    .map((tag) => ({ tag, rows: rows.filter((r) => r.tags?.includes(tag)) }))
    .filter((group) => uniqueSources(group.rows) > 1)
    .sort((a, b) => b.rows.length - a.rows.length);
  let intro;
  if (main) {
    const label = main.tag === 'Agent' ? '智能体' : main.tag;
    intro = `当天收录的资讯中，有 ${main.rows.length} 条涉及「${label}」，来自 ${uniqueSources(main.rows)} 个来源。`;
  } else {
    const [section, entries] = Object.entries(Object.groupBy(rows, (r) => r.category)).sort(
      (a, b) => b[1].length - a[1].length,
    )[0];
    intro = `「${section}」收录 ${entries.length} 条动态，来自 ${uniqueSources(entries)} 个信息源。`;
  }
  const highlights = stories
    .slice(1)
    .filter((s) => s.category !== stories[0].category && chinese(s.title) && s.title.length <= 55);
  const angles = highlights.filter((s) => !/ 发布 v?\d+\.\d+\.\d+$/i.test(s.title));
  const teasers = (angles.length ? angles.slice(0, 2) : highlights.slice(0, 1)).map((s) =>
    s.title.replace(/([^。！？])$/, '$1。'),
  );
  return [...teasers, intro].join('');
}

export function updateDaily({ items, previous = [], now = Date.now() }) {
  const latest = Math.floor(now / DAY);
  const issues = new Map(previous.map((issue) => [issue.date, issue]));
  // Start with one week, then catch up missed days without changing a published issue.
  const oldest = [...issues.keys()].sort()[0];
  const first = oldest ? Math.max(latest - 29, Date.parse(oldest) / DAY) : latest - 6;
  const legacy = new Set(previous.filter(e => !e.cutoff).flatMap(e => e.stories.map(s => s.id)));
  const days = new Map();
  for (const item of items) {
    // Exact timestamps are half-open [08:00, 08:00). Date-only news waits for the next morning.
    const day = Math.floor(Date.parse(item.publishedAt) / DAY) + 1;
    if (legacy.has(item.id)) continue;
    if (!Number.isFinite(day) || day < first || day > latest || issues.has(dateOf(day))) continue;
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(item);
  }
  for (const [day, rows] of days) {
    const stories = pick(rows);
    if (!stories.length) continue;
    const date = dateOf(day);
    issues.set(date, {
      date,
      statsDate: dateOf(day - 1),
      cutoff: new Date(day * DAY).toISOString(),
      generatedAt: new Date(now).toISOString(),
      headline: stories[0].title,
      overview: overview(rows, stories),
      total: rows.length,
      sourceCount: uniqueSources(rows),
      stories,
    });
  }
  return [...issues.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
}
