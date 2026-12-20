// Persist every topic's cognitive state on its own branch. Each successful research
// pass is one commit, so git history is the version history of what the agents believed.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { envSecrets, findSecrets } from '../lib/cognition/sanitize.mjs';

const ref = 'refs/heads/radar-cognition';
const allowed =
  /^(?:manifest\.json|briefs\/\d{4}-\d{2}-\d{2}\.json|topics\/[a-z][a-z0-9-]{1,39}\/(?:state|evidence|runs)\.json)$/;
const identity = {
  GIT_AUTHOR_NAME: 'github-actions[bot]',
  GIT_AUTHOR_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
};

function walk(dir, base = dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path, base) : [relative(base, path).split('\\').join('/')];
  });
}

export function cognitionArchive(command, dir = process.cwd()) {
  const work = join(dir, '.radar');
  const files = join(work, 'cognition');
  const parent = join(work, 'cognition-parent');
  const git = (args, options = {}) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      ...options,
      env: {
        ...process.env,
        ...identity,
        GIT_COMMITTER_NAME: identity.GIT_AUTHOR_NAME,
        GIT_COMMITTER_EMAIL: identity.GIT_AUTHOR_EMAIL,
        GIT_TERMINAL_PROMPT: '0',
        ...options.env,
      },
    });
  if (command === 'restore') {
    mkdirSync(work, { recursive: true });
    // A failed remote lookup must not be mistaken for a first run.
    const remote = git(['ls-remote', '--refs', 'origin', ref]).trim();
    if (!remote) {
      if (existsSync(files)) throw new Error('认知分支不存在但本地已有工作副本，请使用干净的工作目录。');
      writeFileSync(parent, '');
      console.log('尚无认知分支，将从随项目提供的研究起点开始。');
      return;
    }
    git(['fetch', '--no-tags', '--depth=1', 'origin', ref]);
    const base = git(['rev-parse', 'FETCH_HEAD']).trim();
    const names = git(['ls-tree', '-r', '--name-only', base]).trim().split('\n').filter(Boolean);
    const unknown = names.filter((name) => !allowed.test(name));
    if (unknown.length) throw new Error('认知分支包含未知文件，拒绝改写：' + unknown.slice(0, 3).join('、'));
    rmSync(files, { recursive: true, force: true });
    mkdirSync(files, { recursive: true });
    const tar = git(['archive', '--format=tar', base], { encoding: 'buffer' });
    execFileSync('tar', ['-x', '-C', files], { input: tar });
    const manifest = JSON.parse(readFileSync(join(files, 'manifest.json'), 'utf8'));
    if (manifest.schema !== 1) throw new Error('认知状态版本不受支持。');
    writeFileSync(parent, base);
    console.log(
      '已恢复 ' +
        names.filter((n) => n.endsWith('state.json')).length +
        ' 个议题的认知状态，版本 ' +
        base.slice(0, 8),
    );
    return;
  }
  if (command !== 'save') throw new Error('请使用 restore 或 save');
  const base = readFileSync(parent, 'utf8').trim();
  if (base && !/^[0-9a-f]{40,64}$/.test(base)) throw new Error('上次认知版本无效。');
  if (!existsSync(join(files, 'manifest.json'))) {
    console.log('本轮没有认知状态可保存。');
    return;
  }
  const names = walk(files);
  const unknown = names.filter((name) => !allowed.test(name));
  if (unknown.length) throw new Error('认知目录包含未知文件：' + unknown.slice(0, 3).join('、'));
  // This branch is public. Stop if anything resembling a credential got in.
  const secrets = envSecrets();
  const versions = [];
  for (const name of names) {
    const text = readFileSync(join(files, name), 'utf8');
    JSON.parse(text);
    if (findSecrets(text, secrets).length) throw new Error('认知状态疑似包含凭据，已停止保存：' + name);
    if (name.endsWith('/state.json')) versions.push(name.split('/')[1] + ' v' + JSON.parse(text).version);
  }
  const index = join(work, 'cognition-index');
  rmSync(index, { force: true });
  const gitDir = git(['rev-parse', '--absolute-git-dir']).trim();
  const staged = {
    cwd: files,
    env: { GIT_INDEX_FILE: index, GIT_DIR: gitDir, GIT_WORK_TREE: files },
  };
  git(['add', '-A', '-f', '.'], staged);
  const tree = git(['write-tree'], staged).trim();
  rmSync(index, { force: true });
  if (base && tree === git(['rev-parse', base + '^{tree}']).trim()) {
    console.log('认知状态没有变化，跳过提交。');
    return;
  }
  const manifest = JSON.parse(readFileSync(join(files, 'manifest.json'), 'utf8'));
  const commit = git([
    'commit-tree',
    tree,
    ...(base ? ['-p', base] : []),
    '-m',
    'Update cognition ' + manifest.updatedAt + '\n\n' + versions.join('\n'),
  ]).trim();
  // A plain fast-forward push. If another run saved first, this one fails and is redone
  // from the newer state by the next scheduled run. Nothing is overwritten.
  git(['push', 'origin', commit + ':' + ref]);
  // A second save in the same job continues from this commit.
  writeFileSync(parent, commit);
  console.log('已保存认知状态 ' + commit.slice(0, 8));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  cognitionArchive(process.argv[2]);
