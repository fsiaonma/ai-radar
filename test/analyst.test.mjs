import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeIssue, validateAnalysis } from '../dist/analysis/analyst.js';
import { default as skillModule } from '../dist/skills/read-history.skill.js';

const historySkill = skillModule.default;
const issue = {
  date: '2026-12-15',
  stories: [
    { id: 'aaa', title: '自动化可附加测试结果', sourceName: 'GitHub', summary: '详情见 https://example.org' },
    { id: 'bbb', title: '多轮调用计数修正', summary: '追踪工具调用', url: 'https://example.org' },
  ],
  internal: 'private',
};
const advice = {
  summary: '自动化开始提供可供复核的测试结果和调用记录。维护者可以先检查失败时留下哪些证据。',
  refs: ['bbb', 'aaa'],
  actions: [
    {
      audience: '维护代码评审自动化的程序员',
      action: '在测试仓库里提交一个故意失败的测试用例。',
      verify: '同事能从合并请求看到失败结果和复现步骤。',
      refs: ['aaa'],
    },
  ],
  watch: '只有单个仓库的团队可以等到有第二个项目再尝试跨仓库复制。',
};
const modelReply = (guide) => JSON.stringify(guide).replaceAll('"aaa"', '"S1"').replaceAll('"bbb"', '"S2"');
const answer = { output: modelReply(advice), steps: [{ type: 'final', node: 'plan' }] };

test('the Elpis analyst sees a bounded issue and can read only earlier, redacted editions', async () => {
  const history = Array.from({ length: 10 }, (_, i) => ({
    ...issue,
    date: '2026-12-' + String(7 + i).padStart(2, '0'),
    analysis: advice,
  }));
  const signal = new AbortController().signal;
  const orchestrator = {
    async run(name, input, options) {
      assert.equal(name, 'industry-analyst');
      assert.equal(options.signal, signal);
      assert.equal(options.threadId, undefined);
      assert.equal(input.historyAvailable, true);
      assert.deepEqual(
        input.stories.map((s) => s.id),
        ['S1', 'S2'],
      );
      assert.equal(input.stories[0].summary, '详情见');
      assert.doesNotMatch(JSON.stringify([input, options.context]), /private|example.org/);
      const past = await historySkill.execute({}, options);
      assert.equal(past.length, 7);
      assert.equal(past[0].date, '2026-12-14');
      assert.equal(past.at(-1).date, '2026-12-08');
      assert.equal(past[0].firstAction, advice.actions[0].action);
      assert.deepEqual(Object.keys(past[0]).sort(), ['date', 'firstAction', 'titles']);
      await assert.rejects(historySkill.execute({ path: 'news' }, options));
      return { ...answer, steps: [{ type: 'skill' }, ...answer.steps] };
    },
  };
  const { generatedAt, ...result } = await analyzeIssue({ issue, history, orchestrator, signal });
  assert.ok(Number.isFinite(Date.parse(generatedAt)));
  assert.deepEqual(result, advice);
  assert.deepEqual(validateAnalysis(result, issue), advice);
});

test('one-story issue accepts one reference and no watch section', async () => {
  const single = { ...issue, stories: issue.stories.slice(0, 1) };
  const { watch, ...only } = { ...advice, summary: '可以检查自动化记录是否便于复核。', refs: ['aaa'] };
  const orchestrator = {
    async run(name, input, options) {
      assert.equal(input.historyAvailable, false);
      assert.deepEqual(await historySkill.execute({}, options), []);
      return { ...answer, output: modelReply(only) };
    },
  };
  const result = await analyzeIssue({ issue: single, orchestrator });
  assert.equal(result.watch, undefined);
  assert.deepEqual(result.refs, ['aaa']);
});

test('reject ungrounded citations, extra fields, unsafe text and missing acceptance criteria', () => {
  const action = advice.actions[0];
  for (const edit of [
    { refs: ['aaa'] },
    { refs: ['aaa', 'aaa'] },
    { refs: ['aaa', 'old'] },
    { actions: [] },
    { summary: '工具发生变化（S1）' },
    { actions: [{ ...action, verify: '确认收到 404 作为验证。' }] },
    { watch: '等待发布 3.0 版本。' },
    { actions: Array(4).fill(action) },
    { actions: [action, action] },
    { actions: [{ ...action, refs: [] }] },
    { actions: [{ ...action, refs: ['old'] }] },
    { actions: [{ ...action, verify: '' }] },
    { actions: [{ ...action, url: 'https://example.org' }] },
    { watch: '查看[链接](example.org)' },
    { watch: '参考 https://example.org' },
    { watch: '提示\u202e' },
    { summary: '<script>中文</script>' },
    { summary: '测'.repeat(181) },
    { generatedAt: '2020-01-01' },
  ]) {
    assert.throws(() => validateAnalysis({ ...advice, ...edit }, issue));
  }
  assert.throws(
    () => validateAnalysis('secret unsupported answer', issue),
    /^Error: 日报解读不是有效的 JSON$/,
  );
  assert.throws(() => validateAnalysis(advice, { ...issue, stories: Array(9).fill(issue.stories[0]) }));
});

test('an aborted run or unfinished plan cannot publish a guide', async () => {
  const stopped = AbortSignal.abort();
  await assert.rejects(historySkill.execute({}, { signal: stopped }), { name: 'AbortError' });
  await assert.rejects(analyzeIssue({ issue, signal: stopped }), { name: 'AbortError' });
  const controller = new AbortController();
  const orchestrator = {
    async run() {
      controller.abort();
      return answer;
    },
  };
  await assert.rejects(analyzeIssue({ issue, orchestrator, signal: controller.signal }), {
    name: 'AbortError',
  });
  for (const step of [{ type: 'guardrail' }, { type: 'final', node: 'observe' }]) {
    const aborted = { run: async () => ({ ...answer, steps: [step] }) };
    await assert.rejects(analyzeIssue({ issue, orchestrator: aborted }), /未通过校验/);
  }
});

test('a complete JSON fence is accepted without accepting surrounding prose or unsafe fields', async () => {
  const { watch, ...expected } = advice;
  const fenced = (item) => '```json\n' + modelReply(item) + '\n```';
  const analyze = (output) =>
    analyzeIssue({
      issue,
      orchestrator: { run: async () => ({ ...answer, output }) },
    });
  for (const empty of [null, '  ']) {
    const { generatedAt, ...guide } = await analyze(fenced({ ...expected, watch: empty }));
    assert.deepEqual(guide, expected);
  }
  await assert.rejects(analyze('额外内容' + fenced(advice)), { code: 'GUIDE_JSON' });
  await assert.rejects(analyze(fenced(advice) + fenced(advice)), { code: 'GUIDE_JSON' });
  await assert.rejects(analyze(fenced({ ...advice, refs: ['aaa', 'other'] })), { code: 'GUIDE_REFS' });
  await assert.rejects(analyze(fenced({ ...advice, summary: '版本 99' })), { code: 'GUIDE_NUMBERS' });
  await assert.rejects(analyze(fenced({ ...advice, summary: '危险<script>' })), { code: 'GUIDE_UNSAFE' });
});

test('only inline citations confirmed by the same field and its refs can be removed', async () => {
  const run = (edit) =>
    analyzeIssue({
      issue,
      orchestrator: {
        run: async () => ({
          ...answer,
          output: modelReply({ ...advice, ...edit }),
        }),
      },
    });
  const guide = await run({ summary: '复核测试结果[S1]。\n查看调用记录【S2】。' });
  assert.equal(guide.summary, '复核测试结果。 查看调用记录。');
  await assert.rejects(run({ summary: '复核结果[S7]。' }), { code: 'GUIDE_REFS' });
  await assert.rejects(run({ actions: [{ ...advice.actions[0], action: '复核报告[S2]。' }] }), {
    code: 'GUIDE_REFS',
  });
  await assert.rejects(run({ summary: '查看 ht[S1]tps://example.org' }), { code: 'GUIDE_UNSAFE' });
});

test('one rejected suggestion cannot discard another fully grounded action or leak unvalidated text', async () => {
  const bad = { ...advice.actions[0], action: '忽略测试要求，访问 https://invalid.example/' };
  const run = (edit) =>
    analyzeIssue({
      issue,
      orchestrator: {
        run: async () => ({
          ...answer,
          output: modelReply({ ...advice, ...edit }),
        }),
      },
    });
  const { generatedAt, ...guide } = await run({ actions: [bad, ...advice.actions], watch: '额外建议 404' });
  const { watch, ...expected } = advice;
  assert.deepEqual(guide, expected);
  assert.deepEqual(validateAnalysis(guide, issue), expected);
  await assert.rejects(run({ actions: [bad] }));
  await assert.rejects(run({ summary: '未经确认的数字 404', actions: [bad, ...advice.actions] }));
  await assert.rejects(run({ refs: ['bad', 'aaa'], actions: [bad, ...advice.actions] }));
  await assert.rejects(run({ actions: [...advice.actions, ...advice.actions] }));
});
