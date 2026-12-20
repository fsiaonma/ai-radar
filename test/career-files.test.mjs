import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { writeDailyFiles } from '../lib/daily-files.mjs';

const names = ['前端', '后端', '客户端', '测试', '架构', 'AI 应用'];
const stamp = '2026-12-18T00:17:00.000Z';
const stories = ['构建工具', '测试框架'].map((title, i) => ({
  id: 'news' + i, title, url: 'https://example.org/news/' + i, sourceName: '开发日志', category: '工具',
}));
const career = {
  outlook: '调试工具可以帮助定位错误。', skills: '学习调试。', plan: '展示一份错误报告。',
  refs: ['news1', 'news0'],
  roles: names.map((name, i) => ({ name, impact: '排查故障', project: '调试报告', refs: ['news' + (i % 2)] })),
};
const guide = {
  generatedAt: stamp, summary: '调试工具更新。', refs: ['news0', 'news1'],
  actions: [{ audience: '工程师', action: '跟踪调用。', verify: '能找到故障位置。', refs: ['news1'] }],
};
const board = 'https://jobs.ashbyhq.com/openai';
const hiring = {
  asOf: stamp, week: 1, previous: 2, month: 4,
  sources: [{ name: 'OpenAI', url: board, ok: true }, { name: 'Ramp', url: 'https://jobs.ashbyhq.com/ramp', ok: false }],
  roles: names.map((name, i) => ({ name, week: i ? 0 : 1, previous: i ? 0 : 2, month: i ? 0 : 4 })),
  examples: [{ role: '前端', title: 'Web Engineer', company: 'OpenAI', url: board + '/abc', date: '2026-12-16' }],
};
const market = {
  dates: Array.from({ length: 31 }, (_, i) => new Date(Date.UTC(2026, 10, 5 + i)).toISOString().slice(0, 10)),
  values: Array.from({ length: 31 }, (_, i) => i === 23 ? 85.05 : 75 + i / 5),
};

async function render(t, data) {
  const root = await mkdtemp(join(tmpdir(), 'radar-career-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const issue = {
    date: '2026-12-17', generatedAt: stamp, overview: '工具更新。', headline: stories[0].title,
    sourceCount: 1, total: 2, stories, ...data,
  };
  await writeDailyFiles(root, [issue]);
  return readFile(join(root, 'news/2026-12/ai-news-2026-12-17.md'), 'utf8');
}

test('Markdown includes career actions, cited role analysis, dated sample counts and index point changes', async (t) => {
  const md = await render(t, { analysis: { ...guide, career }, hiring, market });
  assert.match(md, /## 程序员就业趋势[\s\S]*## 1\. 构建工具/);
  assert.doesNotMatch(md, /程序员指南/);
  for (const value of [career.outlook, career.skills, career.plan]) {
    assert.ok(md.includes(value + ' [原文 02](https://example.org/news/1) [原文 01](https://example.org/news/0)'));
  }
  for (const [i, name] of names.entries()) {
    assert.ok(md.includes('| ' + name + ' | 排查故障 | 调试报告 | [原文 0' + (i % 2 + 1) + ']'));
  }
  assert.ok(md.includes('| 前端 | 1 | 2 | 4 |'));
  assert.ok(md.includes('| 后端 | 0 | 0 | 0 |'));
  assert.ok(md.includes('| **合计** | 1 | 2 | 4 |'));
  assert.ok(md.includes('[Web Engineer](' + board + '/abc)'));
  assert.match(md, /未计入.*Ramp/);
  assert.ok(md.includes('| 81.00 | -4.05 | +6.00 |'));
  assert.match(md, /统计截至 2026-12-05/);
  assert.match(md, /Indeed Hiring Lab.*CC BY 4.0/);
});

test('zero counts, missing sources, a standalone chart and a pre-upgrade report remain distinct', async (t) => {
  const partial = await render(t, { hiring });
  assert.match(partial, /近 30 天/);
  assert.match(partial, /暂无完整的指数数据/);
  assert.doesNotMatch(partial, /AI 解读|程序员指南/);
  const onlyMarket = await render(t, { market, hiring: { ...hiring, sources: [hiring.sources[1]] } });
  assert.match(onlyMarket, /未取得有效招聘样本/);
  assert.doesNotMatch(onlyMarket, /合计|职位示例/);
  assert.match(onlyMarket, /Indeed Hiring Lab/);
  const old = await render(t, { analysis: guide });
  assert.doesNotMatch(old, /就业趋势|招聘样本|在招职位指数/);
  assert.doesNotMatch(old, /程序员指南/);
  assert.match(old, /## 1\. 构建工具/);
});

test('career citations must resolve locally and job URLs must be official, while titles are text', async (t) => {
  const injected = '![x](javascript:evil)\n|<script>';
  const roles = career.roles.map((r) => ({ ...r, impact: injected }));
  const bad = await render(t, {
    hiring: { ...hiring, examples: [{ ...hiring.examples[0], url: board + '.invalid?x=private', title: injected }] },
    analysis: { ...guide, career: { ...career, roles } },
  });
  assert.doesNotMatch(bad, /<script>|!\[x\]|private/);
  assert.equal(bad.match(/\\\|&lt;script&gt;/g)?.length, 7);
  const missing = await render(t, {
    analysis: { ...guide, career: { ...career, roles: [{ ...roles[0], refs: ['unknown'] }] } },
  });
  assert.doesNotMatch(missing, /就业趋势|script/);
  assert.doesNotMatch(missing, /程序员指南/);
  assert.match(missing, /## 1\. 构建工具/);
});
