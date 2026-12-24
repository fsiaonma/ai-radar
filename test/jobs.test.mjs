import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRadar } from '../lib/run.mjs';
import config from '../config/config.default.js';

const morning = Date.parse('2026-12-17T08:00:00+08:00');
const load = async (dir) => JSON.parse(await readFile(join(dir, 'cache.json'), 'utf8'));
const collector = async () => ({
  items: ['2026-12-16', '2026-12-16', '2026-12-15'].map((date, i) => ({
    sourceId: 'deepseek',
    title: ['编程工具支持自动化审查', '新版发布测试报告', '上期模型发布'][i],
    summary: '这里有一篇公开的版本说明。',
    url: 'https://example.com/posts/' + i,
    publishedAt: date,
  })),
  status: [{ id: 'deepseek', ok: true, count: 3 }],
});

async function fixture(t, chat, edit = async () => ({ role: 'assistant', content: '{"rows":[]}' })) {
  const dir = await mkdtemp(join(tmpdir(), 'ai-radar-jobs-'));
  const llm = config.ai.llm;
  const previous = config.ai.store;
  config.ai.store = { trace: join(dir, 'trace'), memory: { path: join(dir, 'memory') } };
  config.ai.llm = {
    default: 'daily',
    models: {
      daily: {
        apiKey: 'fixture',
        use: class {
          // The news editor shares the model. These tests are about the analyst.
          chat = (messages, options) =>
            messages.some((m) => typeof m.content === 'string' && m.content.includes('"task":"edit"'))
              ? edit(messages)
              : chat(messages, options);
        },
      },
    },
  };
  t.after(async () => {
    config.ai.llm = llm;
    config.ai.store = previous;
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  await writeFile(join(dir, 'curated.json'), '[]');
  return { dir, out: dir, seedDir: dir, now: morning, collector, env: {} };
}

test('an Elpis Job calls the history Skill, publishes a cited guide once and reuses it offline', async (t) => {
  const requests = [];
  const options = await fixture(t, async (messages) => {
    requests.push(messages.at(-1));
    if (messages.at(-1).role === 'user') {
      return {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'history',
            type: 'function',
            function: { name: 'read_history', arguments: '{}' },
          },
        ],
      };
    }
    return {
      role: 'assistant',
      content: JSON.stringify({
        summary: '测试结果可用来复核自动化审查。',
        career: {
          outlook: '当自动化审查能给出可复核报告时，工程师需要能判断报告是否如实覆盖本次改动，并解释遗漏的风险。',
          skills: '练习从失败记录还原触发条件，尤其注意区分测试用例失效与真实缺陷，避免照搬审查结论。',
          plan: '为一个小项目准备两组相反的审查案例，在作品集中附上失败截图、复现路径和修复后的对照结果。',
          refs: ['S2', 'S1'],
          roles: ['前端', '后端', '客户端', '测试', '架构', 'AI 应用', 'FDE'].map((name) => ({
            name,
            impact: name + '工程师需要能核对自动化审查的结果和边界。',
            project: '在' + name + '项目中记录一条误报，验证修复能通过回归。',
            refs: ['S1'],
          })),
        },
        refs: ['S2', 'S1'],
        actions: [
          {
            audience: '维护测试的程序员',
            action: '提交一个失败用例。',
            verify: '查看失败记录。',
            refs: ['S1'],
          },
        ],
      }),
    };
  });
  const first = await runRadar(options);
  const issue = first.daily[0];
  assert.equal(issue.date, '2026-12-17');
  assert.equal(first.daily[1].analysis, undefined);
  assert.deepEqual(
    requests.map((req) => req.role),
    ['user', 'tool'],
  );
  assert.match(requests[1].content, /上期模型发布/);
  assert.deepEqual(issue.analysis.refs, issue.stories.map((s) => s.id).reverse());
  assert.equal(issue.analysis.career.roles.length, 7);
  assert.equal(issue.careerRequested, undefined);
  assert.deepEqual(issue.analysis.career.refs, issue.analysis.refs);
  assert.deepEqual(issue.analysis.actions[0].refs, [issue.stories[0].id]);
  const md = await readFile(join(options.dir, 'news/2026-12/ai-news-2026-12-17.md'), 'utf8');
  assert.ok(md.includes(issue.analysis.career.outlook));
  assert.doesNotMatch(md, /程序员指南/);
  assert.match(md, /原文 02/);
  const next = await runRadar({ ...options, now: morning + 1800000 });
  assert.deepEqual(next.daily, first.daily);
  const skipped = { ...options, collector: () => assert.fail('unrequested feed collection') };
  await runRadar(skipped, 'daily-report');
  await runRadar(skipped, 'github-trending');
  assert.deepEqual((await runRadar({ ...skipped, offline: true })).daily, first.daily);
  assert.equal(requests.length, 2);
});

test('invalid model output leaves the base edition intact and retries once across independent jobs', async (t) => {
  let calls = 0;
  const options = await fixture(t, async () => {
    calls++;
    return { role: 'assistant', content: 'sensitive provider output' };
  });
  for (let i = 0; i < 3; i++) {
    const state = await runRadar({ ...options, now: morning + i * 1800000 });
    assert.equal(state.daily[0].stories.length, 2);
    assert.equal(state.daily[0].analysis, undefined);
    assert.equal(state.guideFailures, undefined);
    const raw = await readFile(join(options.dir, 'snapshot.js'), 'utf8');
    assert.doesNotMatch(raw, /sensitive provider output|guideFailures/);
  }
  assert.equal(calls, 2);
  assert.deepEqual((await load(options.dir)).guideFailures, { date: '2026-12-17', count: 2 });
});

test('GitHub receives a safe failure annotation without API error text or model output', async (t) => {
  const previous = process.env.GITHUB_ACTIONS;
  process.env.GITHUB_ACTIONS = 'true';
  t.after(() => {
    if (previous === undefined) delete process.env.GITHUB_ACTIONS;
    else process.env.GITHUB_ACTIONS = previous;
  });
  const calls = [];
  t.mock.method(console, 'warn', (...args) => calls.push(args.join(' ')));
  let attempts = 0;
  const options = await fixture(t, async () => {
    if (++attempts === 1) throw Object.assign(new Error('private provider message'), { status: 401 });
    return { role: 'assistant', content: 'private model response' };
  });
  await runRadar(options);
  await runRadar(options);
  const annotations = calls.filter((line) => line.startsWith('::warning title=程序员指南::'));
  assert.equal(annotations.length, 2);
  assert.match(annotations[0], /HTTP 401/);
  assert.match(annotations[1], /JSON/);
  assert.doesNotMatch(annotations.join(' '), /private/);
});

test('the news editor judges the feed inside the job and the morning edition is picked from its verdicts', async (t) => {
  const packets = [];
  const options = await fixture(
    t,
    async () => ({ role: 'assistant', content: 'no guide today' }),
    async (messages) => {
      const packet = JSON.parse(messages.at(-1).content);
      packets.push(packet);
      return {
        role: 'assistant',
        content: JSON.stringify({
          rows: packet.records.map(({ n, title }) => ({
            n,
            score: title.includes('审查') ? 3 : title.includes('测试') ? 1 : 2,
            type: '发布',
            title,
            summary: '这里有一篇公开的版本说明。',
            why: '可以对照自己的审查流程。',
          })),
        }),
      };
    },
  );
  const state = await runRadar(options);
  assert.equal(packets.length, 1);
  assert.deepEqual(packets[0].records.map((r) => r.source), ['DeepSeek', 'DeepSeek', 'DeepSeek']);
  assert.deepEqual(state.items.map((i) => i.worth).sort(), [1, 2, 3]);
  const [today, yesterday] = state.daily;
  assert.deepEqual(today.stories.map((s) => [s.title, s.section, s.why]), [
    ['编程工具支持自动化审查', '头条', '可以对照自己的审查流程。'],
  ]);
  assert.equal(yesterday.stories[0].title, '上期模型发布');
  // Verdicts are saved with the archive and not asked for again.
  assert.equal(Object.keys((await load(options.dir)).judgments).length, 3);
  await runRadar({ ...options, now: morning + 1800000 });
  assert.equal(packets.length, 1);
});
