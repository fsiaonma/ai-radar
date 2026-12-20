import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from '../lib/store.mjs';
import { SOURCES } from '../lib/feeds.mjs';
import { collectHiringCn, currentHiringCn } from '../lib/hiring-cn.mjs';

const instant = Date.parse('2026-12-16T00:00:00+08:00');
const item = {
  sourceId: 'deepseek',
  url: 'https://example.test/posts/123',
  publishedAt: '2026-12-14',
  title: '开发者功能更新',
  summary: '测试内容',
};
async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'radar-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { out: dir, dir, env: {}, now: instant };
}
function fixture(items, ok = true) {
  return async () => ({
    items,
    status: [{ id: 'deepseek', count: items.length, ok, ...(!ok ? { error: 'timeout' } : {}) }],
  });
}

test('a failed request does not wipe the previous snapshot or mark a stale source as successful', async (t) => {
  const opts = await workspace(t);
  const a = await build({ ...opts, collector: fixture([item]) });
  const b = await build({ ...opts, now: instant + 1000, collector: fixture([], false) });
  assert.equal(a.lastSuccess, b.lastSuccess);
  assert.notEqual(a.lastAttempt, b.lastAttempt);
  assert.equal(b.sources.find((s) => s.id === 'deepseek').ok, false);
  assert.equal(b.items[0].id, a.items[0].id);
  assert.equal(b.items.length, 1);
  const offline = await build({ ...opts, offline: true, collector: () => assert.fail('unexpected call') });
  assert.deepEqual(offline, b);
});
test('on a repeat poll, retain first-seen timestamp and merge a curated entry with its feed', async (t) => {
  const opts = await workspace(t);
  const a = await build({ ...opts, collector: fixture([item]) });
  await writeFile(
    join(opts.dir, 'curated.json'),
    JSON.stringify([
      { ...item, title: '完整中文解读', category: '模型与 API', kind: '官方', sourceName: 'DeepSeek' },
    ]),
  );
  const b = await build({
    ...opts,
    now: instant + 600_000,
    collector: fixture([{ ...item, summary: '更新后的摘要' }]),
  });
  assert.equal(b.items.length, 1);
  assert.equal(b.items[0].title, '完整中文解读');
  assert.equal(b.items[0].firstSeenAt, a.items[0].firstSeenAt);
  assert.equal(b.items[0].id, a.items[0].id);
  assert.equal(b.items[0].curated, true);
});
test('untrusted tags and invalid URLs cannot escape the plain snapshot data', async (t) => {
  const opts = await workspace(t);
  const title = '</script><script>alert(1)</script>';
  const result = await build({
    ...opts,
    collector: fixture([
      { ...item, title },
      { ...item, url: 'javascript:alert(1)' },
    ]),
  });
  const snap = await readFile(join(opts.dir, 'snapshot.js'), 'utf8');
  assert.equal(result.items.length, 1);
  assert.equal(snap.includes('<script>'), false);
  assert.equal(JSON.parse(snap.slice(13, -2)).items[0].title, title);
  assert.equal(result.sources.length, SOURCES.length);
});

test('a release note edit refreshes content across dates without resetting its first arrival', async (t) => {
  const opts = await workspace(t);
  const original = {
    ...item,
    sourceId: 'codex',
    version: '1.0.2',
    url: 'https://github.com/openai/codex/releases/tag/v1.0.2',
  };
  const edited = { ...original, publishedAt: '2026-12-15', summary: '版本说明已更正' };
  const a = await build({ ...opts, collector: fixture([original]) });
  const b = await build({ ...opts, now: instant + 1800000, collector: fixture([edited]) });
  assert.equal(b.items[0].id, a.items[0].id);
  assert.equal(b.items[0].firstSeenAt, a.items[0].firstSeenAt);
  assert.equal(b.items[0].publishedAt, original.publishedAt);
  assert.equal(b.items[0].summary, edited.summary);
  const cache = JSON.parse(await readFile(join(opts.dir, 'cache.json'), 'utf8'));
  assert.equal(cache.items.length, 1);
});

test('a full cache reserves space for the latest post from each infrequent source', async (t) => {
  const opts = await workspace(t);
  const busy = Array.from({ length: 5001 }, (_, i) => ({ ...item, url: item.url + '/' + i }));
  const older = {
    ...item,
    sourceId: 'aider',
    publishedAt: '2025-11-15',
    url: 'https://example.test/latest',
  };
  const oldest = { ...older, publishedAt: '2025-10-15', url: 'https://example.test/obsolete' };
  await build({ ...opts, collector: fixture([...busy, older, oldest]) });
  const cache = JSON.parse(await readFile(join(opts.dir, 'cache.json'), 'utf8'));
  assert.equal(cache.items.length, 5000);
  assert.equal(cache.items.at(-1).url, older.url);
  assert.ok(!cache.items.some((row) => row.url === oldest.url));
});

test('capture employment data only for the latest eligible day and retry only the missing source once', async (t) => {
  const opts = await workspace(t);
  const now = Date.parse('2026-12-15T00:17:00Z');
  const market = {
    dates: Array.from({ length: 31 }, (_, i) => new Date(Date.UTC(2026, 10, 3 + i)).toISOString().slice(0, 10)),
    values: Array(31).fill(80),
  };
  let jobs = 0, index = 0;
  const settings = {
    ...opts, now, collector: fixture([item]),
    marketCollector: async () => { index++; return market; },
    hiringCollector: async () => { jobs++; throw new Error('offline'); },
  };
  const first = await build(settings);
  assert.deepEqual(first.daily[0].market, market);
  assert.equal(first.daily[0].hiring, undefined);
  await build({ ...settings, offline: true });
  await build({ ...settings, task: 'daily-report' });
  assert.equal(jobs, 1);
  await build(settings);
  await build(settings);
  await build({ ...settings, now: now + 86400000 });
  assert.equal(jobs, 2);
  assert.equal(index, 1);
});

test('refresh the current domestic sample when the archived company list is outdated', async (t) => {
  const opts = await workspace(t);
  const now = Date.parse('2026-12-15T00:17:00Z');
  const hiringCn = await collectHiringCn({
    date: '2026-12-14',
    now,
    fetchImpl: async (url) => {
      if (String(url).startsWith('https://careers.tencent.com/')) {
        return Response.json({
          Data: {
            Posts: [
              {
                PostId: '9',
                RecruitPostName: '后端开发工程师',
                LastUpdateTime: '2026年12月14日',
                PostURL: 'https://careers.tencent.com/jobdesc.html?postId=9',
              },
            ],
          },
        });
      }
      return new Response(null, { status: 503 });
    },
  });
  assert.ok(currentHiringCn(hiringCn, '2026-12-14'));
  let reads = 0;
  const settings = {
    ...opts,
    now,
    collector: fixture([item]),
    hiringCnCollector: async () => {
      reads++;
      return hiringCn;
    },
  };
  await build(settings);
  const path = join(opts.dir, 'cache.json');
  const cache = JSON.parse(await readFile(path, 'utf8'));
  cache.daily[0].hiringCn = {
    ...hiringCn,
    sources: hiringCn.sources.filter((s) => ['腾讯', '阿里巴巴', '网易', '字节跳动'].includes(s.name)),
  };
  cache.employmentAttempts = { date: '2026-12-14', count: 2 };
  await writeFile(path, JSON.stringify(cache));
  const refreshed = await build(settings);
  assert.equal(reads, 2);
  assert.equal(refreshed.daily[0].hiringCn.sources.length, hiringCn.sources.length);
  assert.ok(currentHiringCn(refreshed.daily[0].hiringCn, '2026-12-14'));
});

test('upgrade the current legacy edition exactly once, keep its original stories and retain the old guide on failure', async (t) => {
  const opts = await workspace(t);
  const settings = { ...opts, now: Date.parse('2026-12-15T00:17:00Z'), collector: fixture([item]) };
  const first = await build(settings);
  const path = join(opts.dir, 'cache.json');
  const cache = JSON.parse(await readFile(path, 'utf8'));
  cache.daily[0].analysis = { summary: '旧版解读' };
  await writeFile(path, JSON.stringify(cache));
  const failed = await build({ ...settings, analyze: async () => { throw new Error('offline'); } });
  assert.equal(failed.daily[0].analysis.summary, '旧版解读');
  let calls = 0;
  const analyze = async (issue) => {
    calls++;
    assert.equal(issue.careerRequested, true);
    return { career: { outlook: '本期分析' } };
  };
  await build({ ...settings, analyze });
  const next = await build({ ...settings, analyze });
  assert.equal(next.daily[0].analysis.career.outlook, '本期分析');
  assert.deepEqual(next.daily[0].stories, first.daily[0].stories);
  assert.equal(calls, 1);
});
