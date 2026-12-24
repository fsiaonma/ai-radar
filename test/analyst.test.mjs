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
  // Planning quantities are advice, not claims. Figures about the world stay strict.
  for (const bad of ['增长 30%。', '用了 3.5 天。', '涉及 5000 个岗位。', '2027 年会更难。'])
    await assert.rejects(analyze(fenced({ ...advice, summary: advice.summary + bad })), { code: 'GUIDE_NUMBERS' }, bad);
  assert.ok(await analyze(fenced({ ...advice, summary: advice.summary + '可在 2 到 3 周内做 1 个小项目。' })));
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

const career = {
  outlook: '自动化工具能附上测试报告。面试时可以用真实的回归记录展示如何判断失败原因。',
  skills: '把反复抄录结果的时间用于设计可复现的失败场景。',
  plan: '准备一组自动化回归案例，在作品集中展示修改前后的测试结果和调用轨迹。',
  refs: ['aaa', 'bbb'],
  roles: ['前端', '后端', '客户端', '测试', '架构', 'AI 应用', 'FDE'].map((name, i) => ({
    name,
    impact: name + '工作可以关注自动化记录。',
    project: '从' + name + '视角设计一个失败案例并展示复现方法。',
    refs: [i % 2 ? 'aaa' : 'bbb'],
  })),
};
const careerIssue = { ...issue, careerRequested: true };
const market = {
  dates: Array.from({ length: 31 }, (_, i) => new Date(Date.UTC(2026, 10, 14 + i)).toISOString().slice(0, 10)),
  values: Array.from({ length: 31 }, (_, i) => (i === 23 ? 122 : i === 0 ? 119.6 : 120)),
};

test('career analysis uses bounded, dated evidence and restores per-role citations in a single run', async () => {
  const post = {
    title: '<b>Platform Engineer</b> https://example.org/secret',
    role: '后端',
    url: 'https://example.org/job',
    company: 'private',
  };
  let calls = 0;
  const result = await analyzeIssue({
    issue: { ...careerIssue, market, hiring: { examples: Array(20).fill(post), week: 999 } },
    orchestrator: {
      async run(name, input) {
        calls++;
        assert.equal(input.careerRequested, true);
        assert.deepEqual(input.marketContext, { asOf: '2026-12-14', week: '走低', month: '小幅波动' });
        assert.deepEqual(input.hiringExamples, Array(6).fill({ role: '后端', title: 'Platform Engineer' }));
        assert.doesNotMatch(JSON.stringify(input), /private|example.org|999|119\.6/);
        return { ...answer, output: modelReply({ ...advice, career }) };
      },
    },
  });
  assert.equal(calls, 1);
  const { generatedAt, ...stored } = result;
  assert.deepEqual(stored, { ...advice, career });
  assert.deepEqual(validateAnalysis(stored, issue), stored);
  assert.deepEqual(validateAnalysis(advice, issue), advice);
  assert.throws(() => validateAnalysis(advice, careerIssue));
  await assert.rejects(analyzeIssue({ issue: careerIssue, orchestrator: { run: async () => answer } }));
});

test('the analyst skips incomplete or future index windows and keeps the career when an action is rejected', async () => {
  for (const data of [
    null,
    { ...market, dates: market.dates.slice(0, 29) },
    { ...market, dates: market.dates.with(30, '2026-12-16') },
    { ...market, dates: market.dates.with(3, market.dates[2]) },
    { ...market, values: market.values.with(10, null) },
  ]) {
    const result = await analyzeIssue({
      issue: { ...careerIssue, market: data },
      orchestrator: {
        async run(name, input) {
          assert.equal(input.marketContext, undefined);
          assert.equal(input.hiringExamples, undefined);
          const actions = [...advice.actions, { ...advice.actions[0], refs: ['old'] }];
          return { ...answer, output: modelReply({ ...advice, actions, career }) };
        },
      },
    });
    assert.deepEqual(result.career, career);
    assert.deepEqual(result.actions, advice.actions);
  }
});

test('career sections require complete, safe text and specific current-story citations for all seven roles', () => {
  const roles = career.roles;
  const editRole = (change) => ({ roles: roles.with(0, { ...roles[0], ...change }) });
  const read = (edit) => validateAnalysis({ ...advice, career: { ...career, ...edit } }, careerIssue);
  for (const edit of [
    { skills: '' },
    { outlook: '招聘需求增长 ６８％' },
    { plan: '实践见 https://example.org' },
    { refs: ['aaa'] },
    { refs: ['aaa', 'old'] },
    { unsafe: '其他内容' },
    { roles: roles.slice(1) },
    editRole({ name: '其他' }),
    editRole({ name: '后端' }),
    editRole({ refs: [] }),
    editRole({ refs: ['old'] }),
    editRole({ refs: ['aaa', 'aaa'] }),
    editRole({ project: '<script>验证</script>' }),
    editRole({ impact: '处理 502 错误' }),
    editRole({ project: '作品 S8' }),
    editRole({ url: 'https://example.org' }),
  ]) assert.throws(() => read(edit));
  assert.deepEqual(read({ roles: roles.toReversed() }).career, career);
  const legacy = { ...career, roles: career.roles.filter((role) => role.name !== 'FDE') };
  assert.deepEqual(validateAnalysis({ ...advice, career: legacy }, issue).career, legacy);
  assert.throws(() => validateAnalysis({ ...advice, career: legacy }, careerIssue));
});

test('retry keeps only whole supported career sentences and strictly checks the complete result again', async () => {
  const run = (edit) => analyzeIssue({
    issue: { ...careerIssue, retryGuide: true },
    orchestrator: { async run(name, input) {
      assert.ok(input.revision.includes('引用'));
      return { ...answer, output: modelReply({ ...advice, career: { ...career, ...edit } }) };
    } },
  });
  const dubious = '没有来源的统计数字为 38.5%。';
  const { generatedAt, ...guide } = await run({ outlook: career.outlook + dubious });
  assert.deepEqual(guide.career, career);
  assert.deepEqual(validateAnalysis(guide, careerIssue), guide);
  assert.throws(() => validateAnalysis({ ...guide, career: { ...career, outlook: career.outlook + dubious } }, careerIssue));
  await assert.rejects(run({ outlook: dubious }));
  await assert.rejects(run({ skills: '要注意。' + dubious }));
  await assert.rejects(run({ outlook: career.outlook + '见 https://bad.example/ 联系 123。' }));
});
