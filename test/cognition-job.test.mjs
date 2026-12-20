import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runResearch } from '../lib/run.mjs';
import { cognitionArchive } from '../scripts/cognition-archive.mjs';
import config from '../config/config.default.js';

// Fixture runs must never consume credentials from the developer's shell.
delete process.env.RADAR_RESEARCH_API_KEY;
delete process.env.RADAR_DAILY_API_KEY;

const start = Date.parse('2026-12-10T09:00:00+08:00');
const HOUR = 3_600_000;
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
// Elpis registers agents at build time, so the fixture reuses a shipped topic id with its own scope.
const topicFile = {
  id: 'ai-coding',
  title: '演示议题',
  definition: '编程 Agent 如何改变代码评审。',
  goal: '判断代码评审是否正在围绕 Agent 重新设计。',
  coreQuestions: ['代码评审流程正在如何变化？'],
  scope: { include: [{ term: 'code review', weight: 3 }] },
  cadenceHours: 12,
};
const news = (n, host, summary) => ({
  id: 'item' + n,
  title: 'Code review 动态 ' + n,
  summary,
  url: 'https://' + host + '/post/' + n,
  sourceId: 'src' + n,
  sourceName: host,
  kind: '媒体',
  score: 60,
  publishedAt: new Date(start - HOUR).toISOString(),
});

// A scripted model behind the real Elpis orchestrator, skills and agents.
function model(plan) {
  const seen = [];
  const chat = async (messages) => {
    const system = messages[0].content;
    const last = messages.at(-1);
    if (system.includes('复核员')) {
      const refs = [...new Set([...messages.at(-1).content.matchAll(/"ref":\s*"([a-z]\d+)"/g)].map((m) => m[1]))];
      return {
        role: 'assistant',
        content: JSON.stringify({ reviews: refs.map((ref) => ({ ref, verdict: 'accept', note: '引文支持' })) }),
        usage: { inputTokens: 50, outputTokens: 10, totalTokens: 60 },
      };
    }
    if (system.includes('简报')) return { role: 'assistant', content: '{}' };
    assert.match(system, /AI Coding 与软件工程范式演进/);
    const round = plan[seen.filter((m) => m.role === 'user').length - (last.role === 'user' ? 0 : 1)];
    seen.push(last);
    if (last.role === 'user')
      return {
        role: 'assistant',
        content: '',
        tool_calls: round.calls.map((call, i) => ({
          id: 'call' + i,
          type: 'function',
          function: { name: call[0], arguments: JSON.stringify(call[1]) },
        })),
      };
    const tools = messages.filter((m) => m.role === 'tool').map((m) => m.content);
    const evidence = [...new Set(tools.join(' ').match(/E[0-9a-f]{10}/g) || [])];
    return { role: 'assistant', content: JSON.stringify(round.conclude(evidence, tools)) };
  };
  return { chat, seen };
}

async function fixture(t, plan) {
  const root = await mkdtemp(join(tmpdir(), 'radar-cognition-job-'));
  const llm = config.ai.llm;
  const store = config.ai.store;
  const fake = model(plan);
  config.ai.store = { trace: join(root, 'trace'), memory: { path: join(root, 'memory') } };
  config.ai.llm = {
    default: 'research',
    models: {
      research: {
        apiKey: 'fixture',
        use: class {
          chat = fake.chat;
        },
      },
    },
  };
  t.after(async () => {
    config.ai.llm = llm;
    config.ai.store = store;
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  await mkdir(join(root, 'topics'));
  await writeFile(join(root, 'topics', 'ai-coding.json'), JSON.stringify(topicFile));
  await writeFile(join(root, 'settings.json'), JSON.stringify({ externalSearch: false, maxSteps: 6 }));
  git(root, 'init', '-q', '--bare', '-b', 'main', 'remote.git');
  const runner = async (name) => {
    const dir = join(root, name);
    git(root, 'clone', '-q', join(root, 'remote.git'), name);
    return {
      cwd: dir,
      input: {
        dir: join(dir, '.radar', 'cognition'),
        out: join(dir, 'site'),
        seedDir: join(root, 'no-seed'),
        topicsDir: join(root, 'topics'),
        settingsPath: join(root, 'settings.json'),
        humanInputPath: join(root, 'none.json'),
      },
    };
  };
  return { root, runner, fake };
}

test('scheduled runs restore, extend and save the same cognition through Elpis and a git branch', async (t) => {
  const first = news(1, 'alpha.example', '团队把 code review 改为先由 Agent 初审，再由工程师验收。');
  const second = news(2, 'beta.example', '另一家公司也在 code review 中让 Agent 先初审。');
  const { root, runner, fake } = await fixture(t, [
    {
      calls: [
        ['recall_cognition', { section: 'questions', id: '' }],
        [
          'record_evidence',
          { source: 'S1', quote: '团队把 code review 改为先由 Agent 初审', claim: '分工变化', kind: 'fact', judgment: '', stance: '' },
        ],
        // Not in the source: the skill refuses it and the run carries on.
        ['record_evidence', { source: 'S1', quote: '人工评审已被取消', claim: '取消', kind: 'fact', judgment: '', stance: '' }],
        // The model cannot make the agent fetch an address of its choosing.
        ['read_source', { ref: 'https://169.254.169.254/latest/meta-data', focus: '' }],
      ],
      conclude: ([e], tools) => {
        assert.equal(tools.filter((text) => /E[0-9a-f]{10}/.test(text)).length, 1);
        return {
          assessment: 'update',
          summary: '出现 Agent 初审的评审分工。',
          judgments: [{ action: 'new', statement: '代码评审正在转向 Agent 初审。', confidence: 'high', reason: '一个团队的公开做法。', evidence: [e] }],
        };
      },
    },
    {
      calls: [
        ['recall_cognition', { section: 'judgment', id: 'J1' }],
        [
          'record_evidence',
          { source: 'S1', quote: '另一家公司也在 code review 中让 Agent 先初审', claim: '第二家', kind: 'fact', judgment: 'J1', stance: 'supports' },
        ],
      ],
      conclude: (ids, tools) => {
        assert.match(tools[0], /代码评审正在转向 Agent 初审/, 'memory is read back through the skill');
        return {
          assessment: 'update',
          summary: '第二个来源印证。',
          judgments: [{ action: 'reinforce', id: 'J1', confidence: 'high', reason: '第二家公司采用相同做法。', evidence: ids }],
        };
      },
    },
  ]);

  // First scheduled run on a fresh checkout: no branch yet.
  const a = await runner('run-a');
  cognitionArchive('restore', a.cwd);
  const one = await runResearch({ ...a.input, items: [first], now: start });
  assert.equal(one.cycle.results[0].outcome, 'updated');
  assert.equal(one.snapshot.topics[0].judgments[0].confidence, 'low');
  assert.equal(one.brief.mode, 'digest');
  cognitionArchive('save', a.cwd);
  const log = (await json(join(a.input.dir, 'topics', 'ai-coding', 'runs.json')))[0];
  assert.deepEqual(
    log.tools.map((x) => x.tool),
    ['recall_cognition', 'record_evidence', 'record_evidence', 'read_source'],
  );
  assert.ok(log.elpis.research, 'the Elpis run id links the record to its trace');
  assert.equal(log.elpis.assertions.pass, true);
  assert.equal(log.usage.totalTokens > 0, true);
  assert.equal(process.env.RADAR_AGENT_MAX_STEPS, undefined, 'the step limit is scoped to the job');

  // A second runner with nothing on disk: everything it knows comes from the branch.
  const b = await runner('run-b');
  const stale = await runner('run-stale');
  cognitionArchive('restore', b.cwd);
  cognitionArchive('restore', stale.cwd);
  const restored = await json(join(b.input.dir, 'topics', 'ai-coding', 'state.json'));
  assert.equal(restored.judgments[0].statement, '代码评审正在转向 Agent 初审。');
  const two = await runResearch({ ...b.input, items: [first, second], now: start + 25 * HOUR });
  assert.equal(two.cycle.results[0].outcome, 'updated');
  const request = JSON.parse(fake.seen.filter((m) => m.role === 'user')[1].content);
  assert.equal(request.cognition.judgments[0].id, 'J1');
  assert.deepEqual(
    request.signals.map((s) => s.title),
    [second.title],
  );
  const topic = two.snapshot.topics[0];
  assert.equal(topic.judgments[0].confidence, 'medium');
  assert.deepEqual(
    topic.evolution.map((v) => v.type),
    ['formed', 'reinforced'],
  );
  assert.equal(topic.runs.count, 2);
  assert.equal(Object.keys(topic.evidence).length, 2);
  cognitionArchive('save', b.cwd);
  // Saving again without changes makes no commit.
  cognitionArchive('save', b.cwd);
  const remote = join(root, 'remote.git');
  assert.equal(git(remote, 'rev-list', '--count', 'radar-cognition'), '2');
  assert.deepEqual(git(remote, 'ls-tree', '-r', '--name-only', 'radar-cognition').split('\n'), [
    'briefs/2026-12-10.json',
    'briefs/2026-12-11.json',
    'manifest.json',
    'topics/ai-coding/evidence.json',
    'topics/ai-coding/runs.json',
    'topics/ai-coding/state.json',
  ]);
  assert.match(git(remote, 'log', '-1', '--format=%B', 'radar-cognition'), /ai-coding v\d+/);
  // The first version is still there to compare against.
  const old = JSON.parse(git(remote, 'show', 'radar-cognition~1:topics/ai-coding/state.json'));
  assert.equal(old.judgments[0].confidence, 'low');

  // A concurrent runner that started from the older state cannot overwrite the newer one.
  await cp(b.input.dir, stale.input.dir, { recursive: true });
  const manifest = join(stale.input.dir, 'manifest.json');
  await writeFile(manifest, JSON.stringify({ ...(await json(manifest)), updatedAt: '2026-12-12T00:00:00.000Z' }));
  assert.throws(() => cognitionArchive('save', stale.cwd));
  assert.equal(git(remote, 'rev-list', '--count', 'radar-cognition'), '2');

  // Nothing that looks like a credential, and no unexpected file, reaches the public branch.
  const c = await runner('run-c');
  cognitionArchive('restore', c.cwd);
  await writeFile(join(c.input.dir, 'notes.txt'), 'x');
  assert.throws(() => cognitionArchive('save', c.cwd), /未知文件/);
  await rm(join(c.input.dir, 'notes.txt'));
  const statePath = join(c.input.dir, 'topics', 'ai-coding', 'state.json');
  const state = await json(statePath);
  state.lastResearch.summary = 'key sk-abcdefghijklmnopqrstuvwxyz123456';
  await writeFile(statePath, JSON.stringify(state));
  assert.throws(() => cognitionArchive('save', c.cwd), /凭据/);
  assert.equal(git(remote, 'rev-list', '--count', 'radar-cognition'), '2');

  // Without a model key the job still republishes what was last known, unchanged.
  config.ai.llm.models.research.apiKey = '';
  const d = await runner('run-d');
  cognitionArchive('restore', d.cwd);
  const offline = await runResearch({ ...d.input, items: [first, second], now: start + 40 * HOUR });
  assert.deepEqual(offline.cycle.results, [{ topic: 'ai-coding', outcome: 'disabled' }]);
  assert.deepEqual(offline.snapshot.topics[0].judgments, topic.judgments);
  assert.match(await readFile(join(d.cwd, 'site', 'research', 'ai-coding.md'), 'utf8'), /代码评审正在转向 Agent 初审/);
});
