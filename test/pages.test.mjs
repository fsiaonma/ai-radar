import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makePages, validate } from '../scripts/pages.mjs';
import { archive } from '../scripts/archive.mjs';

const clock = Date.parse('2026-12-16T00:00:00+08:00');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const feed = (n) => async () => ({
  items: n
    ? [
        {
          title: 'Item ' + n,
          url: 'https://example.com/item/' + n,
          sourceId: 'deepseek',
          publishedAt: '2026-12-14',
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
      out: join(runner, 'dist'),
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

test('all feeds failed or empty records leave previous deployment unchanged', async (t) => {
  const fixtureRunner = await fixture(t);
  const opts = await fixtureRunner('failure');
  const good = await makePages({ ...opts, collector: feed(1) });
  await assert.rejects(makePages({ ...opts, now: clock + 1800000, collector: feed(0) }), /未取得有效记录/);
  assert.equal((await validate(opts.out)).lastSuccess, good.lastSuccess);
  assert.deepEqual((await readdir(opts.out)).sort(), [
    'app.js',
    'art',
    'index.html',
    'latest.json',
    'logos',
    'mark.svg',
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
