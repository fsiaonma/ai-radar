// Store the rolling feed database, editions and hourly charts in one atomic revision.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ref = 'refs/heads/radar-data';
const identity = {
  GIT_AUTHOR_NAME: 'github-actions[bot]',
  GIT_AUTHOR_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
};
function check(data) {
  const state = JSON.parse(data);
  if (
    !Array.isArray(state?.items) ||
    !state.items.length ||
    !Array.isArray(state.status) ||
    !state.lastSuccess
  )
    throw new Error('归档缺少有效采集结果。');
  return state;
}
export function archive(command, dir = process.cwd()) {
  const files = join(dir, '.radar');
  const git = (args, input) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      input,
      maxBuffer: 64 * 1024 * 1024,
      env: {
        ...process.env,
        ...identity,
        GIT_COMMITTER_NAME: identity.GIT_AUTHOR_NAME,
        GIT_COMMITTER_EMAIL: identity.GIT_AUTHOR_EMAIL,
        GIT_TERMINAL_PROMPT: '0',
      },
    }).trim();
  const parent = join(files, 'parent');
  const cache = join(files, 'cache.json');
  if (command === 'restore') {
    mkdirSync(files, { recursive: true });
    // A failed remote lookup must not be treated as a first run.
    const remote = git(['ls-remote', '--refs', 'origin', ref]);
    if (!remote) {
      if (existsSync(cache)) throw new Error('数据分支不存在但本地有工作缓存，请使用干净的工作目录。');
      writeFileSync(parent, '');
      console.log('首次采集，从随项目提供的启动快照开始。');
      return;
    }
    git(['fetch', '--no-tags', '--depth=1', 'origin', ref]);
    const base = git(['rev-parse', 'FETCH_HEAD']);
    if (git(['ls-tree', '--name-only', base]) !== 'cache.json')
      throw new Error('数据分支包含未知文件，拒绝改写。');
    const data = git(['show', base + ':cache.json']);
    const state = check(data);
    writeFileSync(cache, data);
    writeFileSync(parent, base);
    console.log('已恢复上次采集的 ' + state.items.length + ' 条记录。');
    return;
  }
  if (command !== 'save') throw new Error('请使用 restore 或 save');
  const base = readFileSync(parent, 'utf8').trim();
  if (base && !/^[0-9a-f]{40,64}$/.test(base)) throw new Error('上次归档版本无效。');
  const state = check(readFileSync(cache, 'utf8'));
  if (!state.received || !state.status.some((s) => s.ok)) throw new Error('没有有效的新采集结果。');
  if (base) {
    const old = check(git(['show', base + ':cache.json']));
    const outcomes = (x) => x.status.map((s) => [s.id, s.ok, s.count, s.error]);
    if (
      JSON.stringify(old.items) === JSON.stringify(state.items) &&
      JSON.stringify(old.daily) === JSON.stringify(state.daily) &&
      JSON.stringify(old.articles) === JSON.stringify(state.articles) &&
      JSON.stringify(old.judgments) === JSON.stringify(state.judgments) &&
      JSON.stringify(old.employmentAttempts) === JSON.stringify(state.employmentAttempts) &&
      JSON.stringify(old.guideFailures) === JSON.stringify(state.guideFailures) &&
      JSON.stringify(old.trending) === JSON.stringify(state.trending) &&
      JSON.stringify(old.trendHistory) === JSON.stringify(state.trendHistory) &&
      JSON.stringify(outcomes(old)) === JSON.stringify(outcomes(state))
    ) {
      console.log('资讯、日报、热榜与来源状态均无变化，跳过数据提交。');
      return;
    }
  }
  const blob = git(['hash-object', '-w', '--stdin'], JSON.stringify(state) + '\n');
  const tree = git(['mktree'], '100644 blob ' + blob + '\tcache.json\n');
  const commit = git([
    'commit-tree',
    tree,
    ...(base ? ['-p', base] : []),
    '-m',
    'Update radar archive ' + state.lastSuccess,
  ]);
  // Deliberately a normal fast-forward push. Concurrent remote updates are never overwritten.
  git(['push', 'origin', commit + ':' + ref]);
  console.log('已保存归档 ' + commit.slice(0, 8));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) archive(process.argv[2]);
