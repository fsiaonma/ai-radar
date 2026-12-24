import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { writeDailyFiles } from '../lib/daily-files.mjs';

const code = await readFile(new URL('../public/reports.js', import.meta.url), 'utf8');
const stories = ['构建工具', '自动化测试'].map((name, i) => ({
  id: String(i + 1).padStart(18, '0'),
  url: `https://example.org/posts/${i + 1}`,
  sourceName: '开发日志',
  sourceId: 'release',
  category: '编程工具',
  title: name,
  summary: `${name}支持浏览器。`,
}));
const issue = {
  date: '2026-12-15',
  generatedAt: '2026-12-16T00:17:00Z',
  headline: stories[0].title,
  overview: '两款工具发布更新。',
  total: 12,
  sourceCount: 6,
  stories,
};
const analysis = {
  summary: '可以将构建和回归测试放在同一环境。',
  refs: stories.map((s) => s.id).reverse(),
  actions: [
    {
      audience: '前端工程师',
      action: '在测试仓库运行一次浏览器回归测试。',
      verify: '失败记录包含浏览器日志。',
      refs: [stories[1].id],
    },
  ],
  watch: '暂缓迁移其他仓库。',
  generatedAt: '2026-12-16T00:18:00Z',
};

async function render(t, guide, edition = issue) {
  const daily = [{ ...edition, analysis: guide }];
  const out = await mkdtemp(join(tmpdir(), 'radar-reader-'));
  t.after(() => rm(out, { force: true, recursive: true }));
  await writeDailyFiles(out, daily);
  const markdown = await readFile(join(out, 'news/2026-12/ai-news-2026-12-15.md'), 'utf8');
  const placeholder = () => '';
  // The edition, followed by the employment report that the career topic shows for it.
  const html = runInNewContext(`${code}\nreports.daily() + reports.employment('')`, {
    URL,
    data: { daily },
    esc: (value) => String(value).replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    icon: placeholder,
    stamp: placeholder,
    find: placeholder,
    source: placeholder,
  });
  return { markdown, html };
}

test('career citations in the reader match original story numbers and never surface the retired guide block', async (t) => {
  const names = ['前端', '后端', '客户端', '测试', '架构', 'AI 应用'];
  const career = {
    outlook: analysis.summary,
    skills: '练习复现失败。',
    plan: '做一个回归面板。',
    refs: analysis.refs,
    roles: names.map((name) => ({
      name,
      impact: '验证失败路径。',
      project: '交付独立用例。',
      refs: [stories[1].id],
    })),
  };
  const hiring = {
    asOf: issue.generatedAt,
    sources: [{ name: 'OpenAI', url: 'https://jobs.ashbyhq.com/openai', ok: true }],
    roles: names.map((name, i) => ({ name, week: i, previous: 0, month: i })),
    week: 1,
    previous: 0,
    month: 1,
    examples: [],
  };
  const { markdown, html } = await render(t, { ...analysis, career }, { ...issue, hiring });
  for (const text of [html, markdown]) {
    assert.doesNotMatch(text, /程序员指南|验收标准|暂时观望/);
    for (const label of [career.outlook, issue.overview, ...stories.map((s) => s.title)]) {
      assert.ok(text.includes(label), label);
    }
    assert.ok(text.indexOf('原文 02') < text.indexOf('原文 01'));
  }
  assert.equal(markdown.match(/^## \d+\./gm).length, stories.length);
  assert.match(html, /href="https:\/\/example.org\/posts\/2" [^>]*>原文 02/);
});

test('the base issue remains readable if an analysis is missing or cites another edition', async (t) => {
  const base = await render(t);
  assert.doesNotMatch(base.markdown + base.html, /程序员指南/);
  assert.deepEqual(await render(t, { ...analysis, refs: ['unknown'] }), base);
  assert.deepEqual(await render(t, { ...analysis, actions: [{ ...analysis.actions[0], refs: [] }] }), base);
});

test('ambiguous story IDs cannot redirect a guide citation to another article', async (t) => {
  const duplicate = { ...issue, stories: [...stories, { ...stories[0], url: 'https://example.org/other' }] };
  const { html, markdown } = await render(t, analysis, duplicate);
  assert.doesNotMatch(html + markdown, /程序员指南/);
  assert.match(html, /构建工具/);
});

test('Agent text cannot inject HTML or Markdown into career role readings', async (t) => {
  const payload = '<script>alert(1)</script>\n\n![image](https://invalid.example/)';
  const names = ['前端', '后端', '客户端', '测试', '架构', 'AI 应用'];
  const roles = names.map((name) => ({ name, impact: payload, project: payload, refs: [stories[0].id] }));
  const career = {
    outlook: payload,
    skills: payload,
    plan: payload,
    refs: analysis.refs,
    roles,
  };
  const hiring = {
    asOf: issue.generatedAt,
    sources: [{ name: 'OpenAI', url: 'https://jobs.ashbyhq.com/openai', ok: true }],
    roles: names.map((name, i) => ({ name, week: i, previous: 0, month: i })),
    week: 1,
    previous: 0,
    month: 1,
    examples: [],
  };
  const { html, markdown } = await render(t, { ...analysis, career }, { ...issue, hiring });
  for (const text of [html, markdown]) {
    assert.doesNotMatch(text, /<script>/);
    assert.ok(text.match(/&lt;script&gt;/g).length >= 13);
  }
  assert.doesNotMatch(markdown, /!\[image\]/);
});

const names = ['前端', '后端', '客户端', '测试', '架构', 'AI 应用'];
const career = {
  outlook: '工具可以自动运行测试，解释失败原因仍需开发者判断。',
  skills: '练习复现失败。', plan: '做一个回归面板。', refs: analysis.refs,
  roles: names.map((name) => ({ name, impact: '验证失败路径。', project: '交付独立用例。', refs: [stories[0].id] })),
};
const market = {
  dates: Array.from({ length: 31 }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10)),
  values: Array.from({ length: 31 }, (_, i) => i === 23 ? 83 : 80),
};
const hiring = {
  asOf: issue.generatedAt,
  sources: [{ name: 'OpenAI', url: 'https://jobs.ashbyhq.com/openai', ok: true }],
  roles: names.map((name, i) => ({ name, week: i, previous: 0, month: i })),
  week: 15, previous: 0, month: 15,
  examples: [{ company: 'OpenAI', url: 'https://jobs.ashbyhq.com/openai/abc', date: issue.date,
    title: 'AI Engineer', role: 'AI 应用' }],
};

test('employment report exposes navigable sections, dated evidence, roles and job links', async (t) => {
  const { html, markdown } = await render(t, { ...analysis, career }, { ...issue, market, hiring });
  for (const out of [html, markdown]) {
    for (const text of [career.outlook, '2026-12-01', '-3.00', '0.00', 'AI Engineer'])
      assert.ok(out.includes(text), text);
    assert.doesNotMatch(out, /程序员指南|技能取舍|本周求职行动/);
  }
  assert.ok(markdown.indexOf('程序员就业趋势') > markdown.indexOf('## 1.'));
  assert.ok(html.indexOf('程序员就业趋势') > html.indexOf('构建工具'));
  assert.equal((html.match(/class="role-reading"/g) || []).length, 6);
  assert.match(html, /六类岗位的影响与实践/);
  assert.match(html, /近 30 天/);
  assert.equal((html.match(/class="market-point"/g) || []).length, 31);
  for (const anchor of ['career', 'roles', 'stories']) assert.ok(html.includes('id="' + anchor + '"'));
  // The edition keeps one line that leads to the report, and the report links back.
  assert.ok(html.includes('href="#topic/programmer-career/career/' + issue.date + '"'));
  assert.ok(html.includes('href="#daily/' + issue.date + '"'));
  assert.equal((html.match(/id="career"/g) || []).length, 1);
});

test('an unusable sample or invalid career citation never hides the rest of the edition', async (t) => {
  const bad = { ...career, refs: ['unknown'] };
  const { html } = await render(t, { ...analysis, career: bad }, { ...issue, market, hiring: {
    ...hiring, sources: [{ ...hiring.sources[0], url: 'https://jobs.ashbyhq.com.evil.test/abc' }],
  } });
  assert.doesNotMatch(html, /evil\.test|AI Engineer|class="role-reading"|工具可以自动/);
  assert.match(html, /未取得有效的海外企业招聘样本/);
  assert.match(html, /美国软件开发在招职位指数/);
  assert.doesNotMatch(html, /程序员指南/);
  assert.match(html, /构建工具/);
});

test('data-only editions stay readable when the AI provider is unavailable', async (t) => {
  const { html, markdown } = await render(t, undefined, { ...issue, hiring });
  assert.match(html, /本期数据报告/);
  assert.match(html, /近 30 天/);
  assert.match(markdown, /在招公告样本/);
  assert.doesNotMatch(html, /AI 解读|程序员指南/);
});

test('new editions can add an FDE row without dropping the earlier six-role layout', async (t) => {
  const names = [...career.roles.map((role) => role.name), 'FDE'];
  const nextCareer = {
    ...career,
    roles: names.map((name) => ({ name, impact: '验证失败路径。', project: '交付独立用例。', refs: [stories[0].id] })),
  };
  const nextHiring = {
    ...hiring,
    roles: names.map((name, i) => ({ name, week: i, previous: 0, month: i })),
    week: 21,
    previous: 0,
    month: 21,
  };
  const { html, markdown } = await render(t, { ...analysis, career: nextCareer }, { ...issue, hiring: nextHiring });
  assert.match(html, /七类岗位的影响与实践/);
  assert.equal((html.match(/class="role-reading"/g) || []).length, 7);
  assert.match(html, /<th scope="row">FDE<\/th>/);
  assert.match(markdown, /\| FDE \|/);
});
