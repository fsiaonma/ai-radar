import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makePages, validate } from '../scripts/pages.mjs';
import { archive } from '../scripts/archive.mjs';
import { updateTrending } from '../lib/trending.mjs';

// Fixture runs must never consume credentials from the developer's shell.
delete process.env.RADAR_DAILY_API_KEY;
delete process.env.RADAR_RESEARCH_API_KEY;

const clock = Date.parse('2026-12-16T00:00:00+08:00');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const feed =
  (n, publishedAt = '2026-12-14') =>
  async () => ({
    items: n
      ? [
          {
            title: 'Item ' + n,
            url: 'https://example.com/item/' + n,
            sourceId: 'deepseek',
            publishedAt,
            summary: '内容 <script> 标签',
          },
        ]
      : [],
    status: [{ id: 'deepseek', ok: !!n, count: n ? 1 : 0 }],
  });
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'radar-pages-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'src', 'curated.json'), '[]');
  git(root, 'init', '-q', '--bare', '-b', 'main', 'remote.git');
  return async (name) => {
    const runner = join(root, name);
    await mkdir(runner);
    git(runner, 'init', '-q', '-b', 'main');
    git(runner, 'remote', 'add', 'origin', join(root, 'remote.git'));
    return {
      runner,
      dir: join(runner, '.radar'),
      seed: join(root, 'src'),
      out: join(runner, 'site'),
      now: clock,
    };
  };
}

test('separate runners recover data, preserve IDs, and skip duplicate commits', async (t) => {
  const fixtureRunner = await fixture(t);
  const first = await fixtureRunner('first');
  archive('restore', first.runner);
  const before = await makePages({ ...first, collector: feed(1) });
  archive('save', first.runner);
  const second = await fixtureRunner('second');
  archive('restore', second.runner);
  const after = await makePages({ ...second, now: clock + 1800000, collector: feed(2) });
  assert.equal(after.items.length, 2);
  assert.ok(
    after.items.find((i) => i.id === before.items[0].id && i.firstSeenAt === before.items[0].firstSeenAt),
  );
  archive('save', second.runner);
  const third = await fixtureRunner('third');
  const head = () => git(third.runner, 'ls-remote', '--refs', 'origin', 'refs/heads/radar-data');
  const previous = head();
  archive('restore', third.runner);
  await makePages({ ...third, now: clock + 3600000, collector: feed(2) });
  archive('save', third.runner);
  assert.equal(head(), previous);
  assert.equal(git(third.runner, 'ls-tree', '--name-only', 'FETCH_HEAD'), 'cache.json');
  assert.equal(git(third.runner, 'ls-remote', '--refs', 'origin', 'refs/heads/main'), '');
});

test('an article written while the news stayed the same is still saved', async (t) => {
  const runner = await fixture(t);
  const first = await runner('first');
  archive('restore', first.runner);
  await makePages({ ...first, collector: feed(1) });
  archive('save', first.runner);
  const second = await runner('second');
  archive('restore', second.runner);
  const file = join(second.dir, 'cache.json');
  const cache = JSON.parse(await readFile(file, 'utf8'));
  const articles = { [cache.daily[0].stories[0].id]: { x: 1, v: 2 } };
  await writeFile(file, JSON.stringify({ ...cache, articles }));
  archive('save', second.runner);
  const third = await runner('third');
  archive('restore', third.runner);
  assert.deepEqual(JSON.parse(await readFile(join(third.dir, 'cache.json'), 'utf8')).articles, articles);
});

test('fresh runners persist the Beijing morning issue and hourly charts even with unchanged news', async (t) => {
  const runner = await fixture(t);
  const collector = feed(1, '2026-12-15');
  const legacy = await runner('legacy');
  archive('restore', legacy.runner);
  // Simulate the existing data branch before reports or charts were introduced.
  await writeFile(
    join(legacy.dir, 'cache.json'),
    JSON.stringify({ ...(await collector()), received: 1, lastSuccess: new Date(clock).toISOString() }),
  );
  archive('save', legacy.runner);

  const checks = [];
  async function run(at, stars) {
    const opts = await runner(at.replace(':', '-'));
    archive('restore', opts.runner);
    const now = Date.parse('2026-12-16T' + at + ':00+08:00');
    const fetchImpl = async () => {
      checks.push(at);
      if (stars === null) return new Response(null, { status: 503 });
      return new Response(
        '<article><h2><a href="/team/demo">demo</a></h2>' +
          `<a href="/team/demo/stargazers">${stars}</a><span>5 stars today</span></article>`,
      );
    };
    const trendingCollector =
      stars === undefined ? null : (options) => updateTrending({ ...options, fetchImpl });
    const state = await makePages({ ...opts, now, collector, trendingCollector });
    archive('save', opts.runner);
    return { ...state, out: opts.out };
  }

  const early = await run('07:47', 100);
  assert.deepEqual(early.daily, []);
  // Only the new issue changes on this run. The next runner must restore its original generation time.
  const morning = await run('08:00');
  assert.deepEqual(
    morning.daily.map((i) => i.date),
    ['2026-12-16'],
  );
  const file = join(morning.out, 'news/2026-12/ai-news-2026-12-16.md');
  assert.match(await readFile(file, 'utf8'), /Item 1/);
  const next = await run('08:17', 103);
  assert.deepEqual(next.daily, morning.daily);
  assert.equal(next.trending.items[0].delta, 3);
  assert.deepEqual(next.trendHistory, [early.trending]);
  const sameHour = await run('08:47', 999);
  assert.deepEqual(sameHour.trending, next.trending);
  const failed = await run('09:17', null);
  assert.match(failed.trending.error, /503/);
  assert.deepEqual(failed.trending.items, next.trending.items);
  const retry = await run('09:47', 104);
  assert.equal(retry.trending.items[0].delta, 1);
  assert.deepEqual(retry.trendHistory, [next.trending, early.trending]);
  assert.deepEqual(checks, ['07:47', '08:17', '09:17', '09:47']);
});

test('all feeds failed or empty records leave previous deployment unchanged', async (t) => {
  const fixtureRunner = await fixture(t);
  const opts = await fixtureRunner('failure');
  const good = await makePages({ ...opts, collector: feed(1) });
  await assert.rejects(makePages({ ...opts, now: clock + 1800000, collector: feed(0) }), /未取得有效记录/);
  assert.equal((await validate(opts.out)).lastSuccess, good.lastSuccess);
  assert.deepEqual((await readdir(opts.out)).sort(), [
    'app.js',
    'art',
    'cognition-view.js',
    'cognition.css',
    'cognition.js',
    'cognition.json',
    'index.html',
    'latest.json',
    'logos',
    'mark.svg',
    'news',
    'read',
    'read.css',
    'read.js',
    'reports.css',
    'reports.js',
    'research',
    'share.css',
    'share.js',
    'snapshot.js',
    'style.css',
  ]);
  const js = await readFile(join(opts.out, 'snapshot.js'), 'utf8');
  assert.ok(!js.includes('<script>'));
  await writeFile(join(opts.out, 'latest.json'), '{}');
  await assert.rejects(validate(opts.out), /不一致/);
});

test('unknown branch contents are preserved and rejected', async (t) => {
  const fixtureRunner = await fixture(t);
  const { runner } = await fixtureRunner('conflict');
  await writeFile(join(runner, 'other'), 'reserved');
  git(runner, 'add', 'other');
  git(
    runner,
    '-c',
    'user.name=Unit Test',
    '-c',
    'user.email=test@example.org',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'sample',
  );
  git(runner, 'push', '-q', 'origin', 'HEAD:refs/heads/radar-data');
  assert.throws(() => archive('restore', runner), /未知文件/);
});
