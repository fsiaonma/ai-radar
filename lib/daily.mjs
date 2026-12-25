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
  const { id, category, title, url, sourceId, sourceName, publishedAt } = row;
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
    ...(publishedAt ? { publishedAt } : {}),
    title: release ? release[1] + ' 发布 ' + release[2] : title,
    ...(row.impact ? { impact: row.impact } : {}),
    ...(row.why ? { why: row.why } : {}),
    ...(row.type ? { type: row.type } : {}),
    ...(row.outlets > 1 ? { outlets: row.outlets } : {}),
    ...(row.originalTitle ? { originalTitle: row.originalTitle, originalSummary: row.originalSummary || '' } : {}),
    summary: summary === title ? '' : summary,
  };
}

// The parts of an edition, in reading order. Each holds up to five stories.
export const SECTIONS = ['头条', '行业与职业', '工程与技术', '模型'];
const QUOTA = 5;
// One source gives a part two stories and an edition five, so no outlet fills a page.
const PER_PART = 2;
const PER_EDITION = 5;
// Verdicts from before 模型 was a type of its own file a model under 发布 or 实践.
const modelTitle = /(?:大|小|开源|世界|动作|规划|基础|语言|视觉|推理|多模态|权重)模型(?!.*网关)|模型测试|Transformer|MiniCPM|GPT-\d/i;
function sectionOf(row) {
  if (row.type === '模型') return SECTIONS[3];
  if (row.type !== '发布' && row.type !== '实践') return SECTIONS[1];
  return modelTitle.test(row.title) ? SECTIONS[3] : SECTIONS[2];
}
const routine = (r) => /^(?:chore|bump|docs|ci)(?:\(|:)|^llama\.cpp b\d+\b/i.test(r.title);

// Without an editor's verdict the site's own relevance score orders the day.
function fallback(rows) {
  const ranked = rows
    .filter((r) => !routine(r))
    .map((row) => ({
      row,
      weight:
        (row.score || 0) + (row.curated ? 8 : 0) + (chinese(row.title) ? 5 : 0) + (row.summary ? 3 : 0),
    }))
    .sort((a, b) => b.weight - a.weight);
  const stories = [];
  const sources = new Map();
  for (const { row } of ranked) {
    const count = sources.get(row.sourceId) || 0;
    // A short issue on a quiet day reads better than one outlet filling it.
    if (count >= 2 || (count && row.version)) continue;
    stories.push(story(row));
    sources.set(row.sourceId, count + 1);
    if (stories.length === 8) break;
  }
  return { stories, releases: [] };
}

const isRelease = (r) => Boolean(r.version) && !r.curated;

// What the editor found worth reading, weightiest first.
function worthy(rows) {
  // The editor's verdict leads. Several outlets covering one event is a sign of weight.
  const weight = (r) =>
    r.worth * 30 + Math.min(3, (r.outlets || 1) - 1) * 8 + (r.curated ? 10 : 0) + (r.score || 0) / 5;
  return rows.filter((r) => r.worth >= 2 && !routine(r)).sort((a, b) => weight(b) - weight(a));
}

function pick(rows) {
  // Paper listings, per-commit builds and patch releases never make an edition.
  const open = rows.filter((r) => !r.background);
  if (!open.some((r) => Number.isInteger(r.worth))) return fallback(open);
  const good = worthy(open);
  const articles = good.filter((r) => !isRelease(r));
  // Version updates are read as one line, unless nothing else happened that day.
  const candidates = articles.length ? articles : good.slice(0, 1);
  if (!candidates.length) return { stories: [], releases: [] };
  const stories = [];
  const used = new Set();
  const take = (row, section) => {
    const part = stories.filter((s) => s.section === section);
    const from = (list) => list.filter((s) => s.sourceId === row.sourceId).length;
    if (used.has(row) || part.length >= QUOTA || from(part) >= PER_PART || from(stories) >= PER_EDITION) return;
    stories.push({ ...story(row), section });
    used.add(row);
  };
  // The weightiest stories lead, whatever their kind. The rest go to their own part.
  for (const row of candidates) take(row, SECTIONS[0]);
  for (const row of candidates) take(row, sectionOf(row));
  stories.sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section));
  const releases = good
    .filter((r) => isRelease(r) && !used.has(r))
    .slice(0, 6)
    .map((r) => {
      const { id, title, url, sourceName } = story(r);
      return { id, title, url, sourceName };
    });
  return { stories, releases };
}

function overview(rows, stories, releases) {
  // An edited issue says what it holds. The lead story already carries its own reason.
  if (stories[0].section) {
    const parts = SECTIONS.slice(1)
      .map((name) => [name, stories.filter((s) => s.section === name).length])
      .filter(([, count]) => count)
      .map(([name, count]) => count + ' 条' + name);
    if (releases.length) parts.push(releases.length + ' 个版本更新');
    const lead = stories
      .filter((s) => s.section === SECTIONS[0])
      .map((s) => s.title.replace(/[。.！!？?]+$/u, ''))
      .join('；');
    return '头条：' + lead + '。' + (parts.length ? '另有 ' + parts.join('、') + '。' : '');
  }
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

// A pick whose page cannot be turned into an article gives its place to the next best story
// of its part. The others stay where they are. Returns null when nothing can be changed.
export function replaceStories(issue, items, unwritable) {
  if (!issue?.stories[0]?.section) return null;
  const day = Date.parse(issue.date) / DAY;
  const rows = items.filter((r) => !r.background && Math.floor(Date.parse(r.publishedAt) / DAY) + 1 === day);
  const candidates = worthy(rows).filter((r) => !isRelease(r));
  const stories = [...issue.stories];
  const replaced = new Set(issue.replaced || []);
  const taken = new Set(stories.map((s) => s.id));
  let changed = false;
  stories.forEach((old, i) => {
    if (!unwritable(old.id)) return;
    // One more story from a source is better than a pick with nothing to read.
    const find = (limit) =>
      candidates.find(
        (r) =>
          !taken.has(r.id) &&
          !replaced.has(r.id) &&
          (old.section === SECTIONS[0] || sectionOf(r) === old.section) &&
          stories.filter((s, j) => j !== i && s.section === old.section && s.sourceId === r.sourceId).length < limit,
      );
    const next = find(PER_PART) || find(PER_PART + 1);
    if (!next) return;
    stories[i] = { ...story(next), section: old.section };
    taken.add(next.id);
    replaced.add(old.id);
    changed = true;
  });
  if (!changed) return null;
  // The career guide cites the stories it was written from, so it is written again.
  const { releases = [], analysis: _, ...rest } = issue;
  const left = releases.filter((r) => !taken.has(r.id));
  return {
    ...rest,
    stories,
    replaced: [...replaced],
    headline: stories[0].title,
    overview: overview(rows, stories, left),
    ...(left.length ? { releases: left } : {}),
  };
}

export function updateDaily({ items, previous = [], now = Date.now() }) {
  const latest = Math.floor(now / DAY);
  const issues = new Map(previous.map((issue) => [issue.date, issue]));
  // Today's edition, if it was laid out the old way, is picked again from the same news.
  const today = dateOf(latest);
  const outdated = issues.get(today)?.stories.some((s) => s.section && !SECTIONS.includes(s.section))
    ? issues.get(today)
    : null;
  if (outdated) issues.delete(today);
  // Start with the two days the editor has read, then catch up missed days without
  // changing a published issue.
  const oldest = [...issues.keys()].sort()[0];
  const first = oldest ? Math.max(latest - 29, Date.parse(oldest) / DAY) : latest - 1;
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
    const date = dateOf(day);
    // Stories already found impossible to write up are not picked a second time.
    const dropped = new Set((date === today && outdated?.replaced) || []);
    const { stories, releases } = pick(rows.filter((r) => !dropped.has(r.id)));
    if (!stories.length) continue;
    // What was gathered for the day, such as the job figures, stays with it.
    const { releases: _, ...kept } = (date === today && outdated) || {};
    issues.set(date, {
      ...kept,
      date,
      statsDate: dateOf(day - 1),
      cutoff: new Date(day * DAY).toISOString(),
      generatedAt: new Date(now).toISOString(),
      headline: stories[0].title,
      overview: overview(rows, stories, releases),
      total: rows.length,
      sourceCount: uniqueSources(rows),
      stories,
      ...(releases.length ? { releases } : {}),
    });
  }
  if (outdated && !issues.has(today)) issues.set(today, outdated);
  return [...issues.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
}
