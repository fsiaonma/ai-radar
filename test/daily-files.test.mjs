import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeDailyFiles } from '../lib/daily-files.mjs';

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'radar-daily-files-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const story = {
  title: '开发工具新增调试功能',
  category: '编程工具',
  sourceName: '开发者社区',
  url: 'https://example.org/release',
  summary: '调试器可以在浏览器中运行。',
};
const issue = {
  date: '2026-12-01',
  generatedAt: '2026-12-02T00:17:13.000Z',
  headline: story.title,
  overview: '当天收录了多个开发者工具的更新。',
  total: 12,
  sourceCount: 6,
  stories: [story, { ...story, title: '其他事件', summary: undefined }],
};
const read = (dir, file) => readFile(join(dir, 'news', file), 'utf8');

test('exports a dated digest with its sources and a newest-first archive across months', async (t) => {
  const out = await workspace(t);
  await writeDailyFiles(out, [{ ...issue, date: '2026-11-30' }, issue]);
  const index = await read(out, 'index.md');
  assert.match(index, /\]\(2026-12\/ai-news-2026-12-01.md\).*\n.*\]\(2026-11\/ai-news-2026-11-30.md\)/);
  const digest = await read(out, '2026-12/ai-news-2026-12-01.md');
  assert.match(digest, /^# AI 行业日报 · 2026-12-01\n/);
  assert.match(digest, /6 个来源的 12 条资讯中精选 2 条/);
  assert.ok(digest.includes(issue.overview));
  assert.ok(digest.includes(story.summary));
  assert.ok(digest.includes('编程工具 · 2026-12-01 · [开发者社区 原文](https://example.org/release)'));
  assert.ok(digest.includes('2026-12-02 08:17（北京时间）'));
  assert.doesNotMatch(digest, /undefined/);
});

test('untrusted headlines, summaries, and link text cannot create HTML or Markdown links', async (t) => {
  const out = await workspace(t);
  const payload = '![x](https://example.org/image)\n\n<script>alert()</script>';
  const article = {
    ...story,
    title: payload,
    sourceName: payload,
    summary: payload,
    url: 'https://example.org/abc(foo)?q=one&v=2',
  };
  await writeDailyFiles(out, [{ ...issue, headline: payload, stories: [article] }]);
  for (const file of ['index.md', '2026-12/ai-news-2026-12-01.md']) {
    const text = await read(out, file);
    assert.doesNotMatch(text, /<script>|!\[x\]/);
    assert.ok(text.includes('!\\[x\\]'));
    assert.ok(text.includes('&lt;script&gt;'));
  }
  assert.ok((await read(out, '2026-12/ai-news-2026-12-01.md')).includes('/abc%28foo%29?q=one&amp;v=2'));
});

test('empty input writes nothing and bad dates and links fail before creating files', async (t) => {
  const out = await workspace(t);
  await writeDailyFiles(out, []);
  for (const date of ['../../oops', '2026-02-30', '2026-13-01']) {
    await assert.rejects(writeDailyFiles(out, [issue, { ...issue, date }]), /日期无效/);
  }
  for (const url of ['javascript:alert(1)', 'https://alice:pw@example.org']) {
    await assert.rejects(writeDailyFiles(out, [{ ...issue, stories: [{ ...story, url }] }]), /链接无效/);
  }
  assert.deepEqual(await readdir(out), []);
});
