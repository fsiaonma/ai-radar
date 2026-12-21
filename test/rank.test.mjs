import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank } from '../lib/rank.mjs';

const now = Date.parse('2026-12-16T00:45:00+08:00');
const sample = (data = {}) => ({
  sourceId: 'example',
  sourceName: 'Example',
  title: 'New developer tools',
  summary: 'Details',
  url: 'https://example.org/posts/new',
  publishedAt: '2026-12-15',
  category: '编程工具',
  kind: '官方',
  ...data,
});
const ranked = (...items) => rank(items, { now });

test('validates URLs and calendar dates; date-only stories use the Shanghai calendar', () => {
  const bad = [
    null,
    { title: 'incomplete' },
    sample({ title: '  ' }),
    ...['javascript:alert(1)', 'ftp://feed.io/', '/a', 'https://', 'https://me:pass@feed.io/'].map((url) =>
      sample({ url }),
    ),
    ...['tomorrow', '2026-02-29', '2026-12-17', '2026-12-15T16:46:00Z', '2026-11-31'].map((publishedAt) =>
      sample({ publishedAt }),
    ),
  ];
  assert.deepEqual(ranked(...bad), []);
  const [today] = ranked(sample({ publishedAt: '2026-12-16' }));
  assert.equal(today.publishedAt, '2026-12-16');
  assert.throws(() => rank([], { now: 'n/a' }), /Invalid ranking time/);
});

test('merges URL variants without modifying input or losing the original ID and first seen time', () => {
  const original = Object.freeze(
    sample({
      url: 'https://www.example.org/posts/new/?b=2&utm_source=rss&a=1#details',
      firstSeenAt: '2026-12-14T12:00:00Z',
    }),
  );
  const edited = sample({
    url: 'https://example.org/posts/new?a=1&b=2',
    title: '开发者工具新增终端功能',
    firstSeenAt: '2026-12-15T13:00:00Z',
    curated: true,
    impact: '支持终端运行',
    action: '试运行一个项目',
  });
  const feed = ranked(edited, original);
  assert.equal(feed.length, 1);
  assert.equal(feed[0].id, ranked(original)[0].id);
  assert.equal(feed[0].firstSeenAt, '2026-12-14T12:00:00.000Z');
  assert.equal(feed[0].title, edited.title);
  assert.equal(feed[0].sources.length, 1);
  assert.deepEqual(feed, ranked(original, edited));
  assert.equal(ranked(original, sample({ url: 'https://example.org/posts/new?a=2&b=2' })).length, 2);
});

test('keeps distinct dates and patch releases on rolling changelogs', () => {
  const log = sample({ url: 'https://docs.example.org/changelog/', title: 'Daily updates' });
  const result = ranked(
    log,
    { ...log, publishedAt: '2026-12-16' },
    { ...log, version: '2.1.1' },
    { ...log, version: '2.1.2' },
  );
  assert.equal(result.length, 4);
  assert.equal(new Set(result.map((e) => e.id)).size, 4);
});

test('merges syndicated headlines and dated translation pairs, preserving evidence and distinct stories', () => {
  const title = '开发平台公布新版本工具调用适配方案和迁移路线';
  const one = sample({ title });
  const two = sample({
    title: title + '。',
    sourceId: 'press',
    kind: '媒体',
    url: 'https://news.example.org/story/2',
  });
  const [story] = ranked(two, one);
  assert.equal(story.sources.length, 2);
  assert.equal(story.sources[0].kind, '官方');
  assert.ok(story.score > ranked(one)[0].score);
  const day = sample({ url: 'https://api-docs.deepseek.com/zh-cn/updates/#时间-2026-12-15' });
  assert.equal(ranked(day, { ...day, title: '新版模型更新', curated: true }).length, 1);
  assert.equal(ranked(day, { ...day, title: '新版模型更新', curated: true })[0].sources.length, 1);
  const article = {
    ...day,
    title: '新版模型更新',
    url: 'https://api-docs.deepseek.com/zh-cn/news/news261215/',
  };
  assert.equal(ranked(day, article).length, 1);
  assert.equal(ranked(day, article)[0].sources.length, 2);
  assert.equal(
    ranked(day, { ...day, url: day.url.replace('12-15', '12-14'), publishedAt: '2026-12-14' }).length,
    2,
  );
});

test('groups cross-language release announcements by product and version, excluding unrelated releases and reviews', () => {
  const upstream = sample({
    sourceId: 'codex',
    sourceName: 'Codex CLI',
    version: '0.130.1',
    title: 'Codex CLI 0.130.1',
    url: 'https://github.com/openai/codex/releases/tag/rust-v0.130.1',
  });
  const news = sample({
    sourceId: 'press',
    title: 'OpenAI 发布 Codex v0.130.1，支持更长的调试任务',
    kind: '媒体',
    curated: true,
  });
  const other = sample({
    sourceId: 'cursor',
    title: 'Cursor 0.130.1 更新',
    url: 'https://example.org/other',
  });
  const commentary = sample({ title: '测评 Codex 0.130.1 新版更新', url: 'https://example.org/review' });
  const result = ranked(other, news, upstream, commentary);
  assert.equal(result.length, 3);
  const merged = result.find((e) => e.id === ranked(upstream)[0].id);
  assert.equal(merged.title, news.title);
  assert.equal(merged.sources.length, 2);
  assert.ok(merged.tags.includes('Codex'));
  assert.deepEqual(result, ranked(news, commentary, other, upstream));
});

test('ranks actionable official items above older announcements and routine patches', () => {
  const top = sample({
    title: '开发者 API 新定价发布',
    action: '核查账单',
    impact: '费用可能增加',
    curated: true,
    tags: ['API', 'API', '定价'],
  });
  const old = sample({ ...top, url: 'https://example.org/old', publishedAt: '2026-10-01' });
  const patch = sample({ title: 'Tool v1.2.3', url: 'https://example.org/patch', version: '1.2.3' });
  const big = sample({ title: 'Tool v2.0.0', url: 'https://example.org/big', version: '2.0.0' });
  const list = ranked(old, top, patch, big);
  assert.deepEqual(
    list.map((e) => e.url),
    [top.url, big.url, patch.url, old.url],
  );
  assert.ok(list.every((e) => Number.isInteger(e.score) && e.score >= 1 && e.score <= 99));
  assert.equal(list[0].tags.filter((t) => t === 'API').length, 1);
});

test('keeps desktop and CLI builds with the same version separate', () => {
  const common = { sourceId: 'qwen', sourceName: 'Qwen Code' };
  const release = sample({
    ...common,
    title: 'Qwen Code Release v0.30.1',
    url: 'https://github.com/QwenLM/qwen-code/releases/tag/v0.30.1',
    version: 'v0.30.1',
  });
  const desktop = {
    ...release,
    title: 'Qwen Code Desktop v0.30.1',
    url: 'https://github.com/QwenLM/qwen-code/releases/tag/desktop-v0.30.1',
    version: 'desktop-v0.30.1',
  };
  assert.equal(ranked(release, desktop).length, 2);
});

test('bulk listings rank below a comparable story from a source that publishes less', () => {
  const paper = { kind: '研究', category: '研究', title: 'A study of agents' };
  const [lab, listing] = ranked(
    sample({ ...paper, sourceId: 'mit', url: 'https://example.org/lab' }),
    sample({ ...paper, sourceId: 'arxiv-ai', title: 'Another study of agents', url: 'https://example.org/listing' }),
  );
  assert.equal(lab.sourceId, 'mit');
  assert.equal(lab.score - listing.score, 12);
});
