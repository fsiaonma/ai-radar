import test from 'node:test';
import assert from 'node:assert/strict';
import { updateDaily } from '../lib/daily.mjs';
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

test('first run bootstraps at most 7 complete days, archive retains at most 30 editions', () => {
  const items = rank(
    Array.from({ length: 38 }, (_, i) =>
      row(i, { publishedAt: new Date(now - (i + 1) * day).toISOString() }),
    ),
    { now },
  );
  const first = updateDaily({ items, now: now - 31 * day });
  assert.equal(first.length, 7);
  assert.equal(first[0].date, '2026-11-15');
  const archive = updateDaily({ items, now, previous: first });
  assert.equal(archive.length, 30);
  assert.equal(archive[0].date, '2026-12-16');
  assert.equal(archive.at(-1).date, '2026-11-17');
});

test('daily highlights favor standalone Chinese coverage and preserve sources across categories', () => {
  const items = rank(
    [
      row(1, { title: '示例工具发布智能体开发套件', category: '编程工具', curated: true }),
      row(2, { title: '智能体如何帮助开发者', category: '研究' }),
      row(3, { category: '模型与 API' }),
      row(4, { category: '开源项目' }),
      ...Array.from({ length: 12 }, (_, i) => row(i + 5, { sourceId: 'media', sourceName: '媒体' })),
      ...Array.from({ length: 5 }, (_, i) => row(i + 20)),
    ],
    { now },
  );
  const [issue] = updateDaily({ items, now });
  assert.equal(issue.total, 21);
  assert.equal(issue.sourceCount, 10);
  assert.match(issue.overview, /2 条.*智能体.*2 个来源/);
  assert.equal(issue.headline, '示例工具发布智能体开发套件');
  assert.equal(issue.stories.length, 8);
  assert.equal(new Set(issue.stories.map((s) => s.category)).size, 5);
  assert.equal(new Set(issue.stories.map((s) => s.sourceId)).size, 8);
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
