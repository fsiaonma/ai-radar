import test from 'node:test';
import assert from 'node:assert/strict';
import { replaceStories, updateDaily } from '../lib/daily.mjs';
import { rank } from '../lib/rank.mjs';

const now = Date.parse('2026-12-16T08:00:00+08:00');
const day = 86_400_000;
const row = (n, extra = {}) => ({
  title: '项目 ' + n + ' 的技术进展',
  url: 'https://example.org/news/' + n,
  publishedAt: '2026-12-15',
  summary: '项目进展与后续安排。',
  sourceId: 'source-' + n,
  sourceName: 'Source ' + n,
  category: '行业动态',
  kind: '官方',
  ...extra,
});

test('08:00 Beijing publishes the preceding 24 hours using publication time, including date-only news', () => {
  const items = rank(
    [
      row(0, { publishedAt: '2026-12-14T23:59:59Z' }),
      row(1, { publishedAt: '2026-12-15T00:00:00Z' }),
      row(2),
      row(3, { publishedAt: '2026-12-15T23:59:59.999Z' }),
      row(4, { publishedAt: '2026-12-16T00:00:00Z' }),
    ],
    { now },
  );
  const previous = updateDaily({ items, now: now - 1 });
  assert.deepEqual(
    previous.map((issue) => issue.date),
    ['2026-12-15'],
  );
  const [issue, earlier] = updateDaily({ items, now, previous });
  assert.equal(issue.date, '2026-12-16');
  assert.equal(issue.generatedAt, '2026-12-16T00:00:00.000Z');
  assert.deepEqual(issue.stories.map((s) => s.sourceId).sort(), ['source-1', 'source-2', 'source-3']);
  assert.deepEqual(earlier, previous[0]);
});

test('issues are immutable, missed days are caught up and no empty issues are fabricated', () => {
  const items = rank([row(0)], { now });
  const previous = updateDaily({ items, now });
  const later = rank(
    [
      row(0, { title: '补充修订' }),
      row(1, { publishedAt: '2026-12-16' }),
      row(2, { publishedAt: '2026-12-18' }),
    ],
    { now: now + 3 * day },
  );
  assert.deepEqual(updateDaily({ items: later, now: now + 3600000, previous }), previous);
  const issues = updateDaily({ items: later, now: now + 3 * day, previous });
  assert.deepEqual(
    issues.map((x) => x.date),
    ['2026-12-19', '2026-12-17', '2026-12-16'],
  );
  assert.equal(issues[2].headline, row(0).title);
  assert.deepEqual(updateDaily({ items: [], now: now + 4 * day, previous: issues }), issues);
  assert.deepEqual(updateDaily({ items: [], now }), []);
});

test('first run bootstraps the two days the editor has read, archive retains at most 30 editions', () => {
  const items = rank(
    Array.from({ length: 38 }, (_, i) =>
      row(i, { publishedAt: new Date(now - (i + 1) * day).toISOString() }),
    ),
    { now },
  );
  const first = updateDaily({ items, now: now - 31 * day });
  assert.equal(first.length, 2);
  assert.equal(first[0].date, '2026-11-15');
  const archive = updateDaily({ items, now, previous: first });
  assert.equal(archive.length, 30);
  assert.equal(archive[0].date, '2026-12-16');
  assert.equal(archive.at(-1).date, '2026-11-17');
});

test('an edited issue leads with the most important story, fills fixed parts and folds releases into one line', () => {
  const judged = (n, worth, type, extra = {}) =>
    row(n, { title: '第 ' + n + ' 条', worth, type, why: '可以据此调整选型。', ...extra });
  const items = [
    judged(1, 2, '发布'),
    judged(2, 3, '行业', { outlets: 3 }),
    judged(3, 3, '发布'),
    judged(4, 2, '实践'),
    judged(5, 2, '实践'),
    judged(6, 2, '实践'),
    judged(7, 2, '招聘'),
    judged(8, 2, '观点', { sourceId: 'source-7' }),
    judged(9, 2, '观点', { sourceId: 'source-7' }),
    judged(10, 1, '发布'),
    judged(11, 0, '行业'),
    judged(12, 3, '发布', { background: true }),
    judged(13, 2, '发布', { version: 'v2.1.0', title: 'Sample CLI v2.1.0' }),
    row(14, { title: '尚未判断的一条' }),
    judged(15, 2, '实践'),
    judged(16, 2, '模型'),
    judged(17, 2, '发布', { title: '某团队开源世界模型' }),
  ].map((item, i) => ({ id: String(i).padStart(18, '0'), score: 50, ...item }));
  const [issue] = updateDaily({ items, now });
  // Several outlets on one event outweigh an equally rated single report.
  assert.equal(issue.headline, '第 2 条');
  // Five lead whatever their kind, then the trade, engineering and models. A model judged
  // before that was a type is told by its title. 第 9 条 is one too many from its source.
  assert.deepEqual(
    issue.stories.map((s) => [s.title, s.section]),
    [
      ['第 2 条', '头条'],
      ['第 3 条', '头条'],
      ['第 1 条', '头条'],
      ['第 4 条', '头条'],
      ['第 5 条', '头条'],
      ['第 7 条', '行业与职业'],
      ['第 8 条', '行业与职业'],
      ['第 6 条', '工程与技术'],
      ['第 15 条', '工程与技术'],
      ['第 16 条', '模型'],
      ['某团队开源世界模型', '模型'],
    ],
  );
  assert.ok(issue.stories.every((s) => s.publishedAt));
  assert.ok(issue.stories.every((s) => s.why && s.type));
  assert.equal(issue.stories[0].outlets, 3);
  assert.deepEqual(issue.releases.map((r) => r.title), ['Sample CLI 发布 v2.1.0']);
  assert.equal(issue.overview, '头条：第 2 条；第 3 条；第 1 条；第 4 条；第 5 条。另有 2 条行业与职业、2 条工程与技术、2 条模型、1 个版本更新。');
  // A pick that cannot be written up gives its place to the next of its part; the rest stay.
  const third = issue.stories.findIndex((s) => s.title === '第 8 条');
  const without = { ...issue, stories: issue.stories.filter((_, i) => i !== third) };
  const lost = without.stories.find((s) => s.title === '第 7 条');
  const swapped = replaceStories(without, items, (id) => id === lost.id);
  assert.deepEqual(
    swapped.stories.map((s) => s.title),
    without.stories.map((s) => (s === lost ? '第 8 条' : s.title)),
  );
  assert.deepEqual(swapped.replaced, [lost.id]);
  // It is not brought back, and with nothing left to offer the pick stays.
  const eighth = swapped.stories.find((s) => s.title === '第 8 条').id;
  const after = replaceStories(swapped, items, (id) => id === eighth);
  assert.equal(after.stories.find((s) => s.section === '行业与职业').title, '第 9 条');
  assert.equal(replaceStories(after, items, () => false), null);
  // Today's edition with a part no longer used is picked again and keeps what was gathered for
  // it. A story already found impossible to write up is not picked a second time.
  const old = { ...issue, stories: [{ ...issue.stories[0], section: '工具与模型更新' }], market: { kept: true }, replaced: [lost.id] };
  const [again] = updateDaily({ items, now, previous: [old] });
  assert.equal(again.stories.length, issue.stories.length);
  assert.ok(!again.stories.some((s) => s.id === lost.id));
  assert.ok(again.stories.some((s) => s.title === '第 9 条'));
  assert.deepEqual(again.market, { kept: true });
  // Without that news it is left as it was.
  assert.deepEqual(updateDaily({ items: [], now, previous: [old] }), [old]);
  // A day on which the editor found nothing worth reading has no issue at all.
  const dull = items.filter((i) => !(i.worth >= 2) || i.background);
  assert.deepEqual(updateDaily({ items: dull, now }), []);
});

test('without an editor the relevance score orders the day and sources stay varied', () => {
  const items = rank(
    [
      row(1, { title: '示例工具发布智能体开发套件', category: '编程工具', curated: true }),
      row(2, { title: '智能体如何帮助开发者', category: '研究' }),
      row(3, { category: '模型与 API' }),
      row(4, { category: '开源项目' }),
      ...Array.from({ length: 12 }, (_, i) => row(i + 5, { sourceId: 'media', sourceName: '媒体' })),
      ...Array.from({ length: 5 }, (_, i) => row(i + 20)),
      row(30, { sourceId: 'llamacpp', title: 'llama.cpp b9000', version: 'b9000' }),
    ],
    { now },
  );
  const [issue] = updateDaily({ items, now });
  assert.equal(issue.total, 22);
  assert.equal(issue.sourceCount, 11);
  assert.match(issue.overview, /2 条.*智能体.*2 个来源/);
  assert.equal(issue.headline, '示例工具发布智能体开发套件');
  assert.equal(issue.stories.length, 8);
  assert.ok(new Set(issue.stories.map((s) => s.sourceId)).size >= 7);
  assert.ok(issue.stories.every((s) => !s.section && s.sourceId !== 'llamacpp'));
  assert.equal(issue.releases, undefined);
  for (const story of issue.stories) {
    const item = items.find((item) => item.id === story.id);
    assert.equal(story.url, item.url);
    assert.equal(story.sourceName, item.sourceName);
    assert.ok(!('sources' in story));
  }
});

test('no duplicate version trains, changelog scaffolding, private signatures or unbounded descriptions', () => {
  const items = rank(
    [
      row(1, {
        title: 'Sample CLI Release v1.2.0',
        version: 'v1.2.0',
        summary: 'Highlights Streamed output. Signed-off-by: Person',
      }),
      row(2, { title: 'Sample CLI v1.1.1', version: 'v1.1.1', sourceId: 'source-1' }),
      row(3, { title: 'chore(deps): bump dependency' }),
      row(4, { summary: '新的模型已上线。'.repeat(60) }),
      row(5, { summary: '点击查看原文>>' }),
    ],
    { now },
  );
  const [issue] = updateDaily({ items, now });
  assert.equal(issue.stories.length, 3);
  const release = issue.stories.find((s) => s.sourceId === 'source-1');
  assert.equal(release.title, 'Sample CLI 发布 v1.2.0');
  assert.equal(release.summary, 'Streamed output.');
  assert.ok(issue.stories.find((s) => s.sourceId === 'source-4').summary.length <= 120);
  assert.equal(issue.stories.find((s) => s.sourceId === 'source-5').summary, '');
});

test('a quiet day never gives one outlet a third story', () => {
  const items = rank(
    [
      ...Array.from({ length: 5 }, (_, i) => row(i, { sourceId: 'media', sourceName: '媒体' })),
      row(5, { sourceId: 'wire', sourceName: '通讯社' }),
      row(6, { sourceId: 'wire', sourceName: '通讯社' }),
      row(7),
    ],
    { now },
  );
  const [issue] = updateDaily({ items, now });
  assert.deepEqual(
    issue.stories.map((s) => s.sourceId).sort(),
    ['media', 'media', 'source-7', 'wire', 'wire'],
  );
});
