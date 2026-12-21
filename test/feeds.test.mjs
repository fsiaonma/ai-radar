import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, SOURCES } from '../lib/feeds.mjs';

const src = (id) => SOURCES.find((s) => s.id === id);
const reply = (t, ...responses) =>
  t.mock.method(globalThis, 'fetch', async () => new Response(responses.shift()));
const entry = (tag, title = tag) => `<entry>
  <title>${title}</title>
  <link href="https://api.github.com/repos/openai/codex" rel="self"/>
  <link rel="alternate" type="text/html" href="https://github.com/openai/codex/releases/tag/${tag}"/>
  <updated>2026-12-12T18:00:00Z</updated>
  <published>2026-12-11T15:00:00Z</published>
  <content type="html">&lt;p&gt;What’s Changed&lt;/p&gt;&lt;li&gt;Faster loading&lt;/li&gt;</content>
</entry>`;
const item = (title, url) => `<item><title><![CDATA[${title}]]></title>
  <link>${url}</link><pubDate>Tue, 15 Dec 2026 20:00:00 +0800</pubDate>
  <description><![CDATA[<p>测&#35797; &amp; 示例<script>throw 1;</script></p>]]></description>
</item>`;

test('catalog uses unique public URLs and known labels', () => {
  assert.equal(new Set(SOURCES.map((s) => s.id)).size, SOURCES.length);
  assert.equal(new Set(SOURCES.map((s) => s.feed)).size, SOURCES.length);
  for (const s of SOURCES) {
    assert.equal(new URL(s.feed).protocol, 'https:');
    assert.ok(['官方', '研究', '开源', '媒体'].includes(s.kind));
    assert.ok(['编程工具', '模型与 API', '开源项目', '研究', '行业动态'].includes(s.category));
  }
});

test('RSS strips HTML, trackers, bad protocols, duplicate links and unrelated finance stories', async (t) => {
  reply(
    t,
    '<rss><channel>' +
      item('Copilot 发布', '/a?utm_campaign=ad&amp;x=2') +
      item('Copilot', 'https://blog.github.com/a?x=2') +
      item('Copilot 新闻', 'javascript:bad()') +
      item('股市行情', '/a') +
      '</channel></rss>',
  );
  const { items, status } = await collect({ sources: [src('github-copilot')] });
  assert.deepEqual(status, [{ id: 'github-copilot', ok: true, count: 1 }]);
  assert.deepEqual(items[0], {
    sourceId: 'github-copilot',
    title: 'Copilot 发布',
    url: 'https://blog.github.com/a?x=2',
    publishedAt: '2026-12-15T12:00:00.000Z',
    summary: '测试 & 示例',
  });
});

test('GitHub Atom extracts stable releases only and uses published before updated', async (t) => {
  reply(
    t,
    '<feed>' + entry('rust-v0.7.0-rc1') + entry('rust-v0.7.0-alpha.2') + entry('rust-v0.7.0') + '</feed>',
  );
  const { items } = await collect({ sources: [src('codex')] });
  assert.equal(items.length, 1);
  assert.equal(items[0].version, '0.7.0');
  assert.equal(items[0].title, 'Codex CLI 0.7.0');
  assert.equal(items[0].publishedAt, '2026-12-11T15:00:00.000Z');
  assert.equal(items[0].summary, 'Faster loading');
});

test('latest stable release fallback if all Atom results are prereleases', async (t) => {
  const fetch = reply(
    t,
    '<feed>' + entry('v1.0.0-nightly.1') + '</feed>',
    JSON.stringify({
      tag_name: 'v0.9.0',
      name: 'v0.9.0',
      body: 'Works',
      html_url: 'https://github.com/openai/codex/releases/tag/v0.9.0',
      published_at: '2026-06-30T04:00:00Z',
    }),
  );
  const { items } = await collect({ sources: [src('codex')] });
  assert.equal(items[0].title, 'Codex CLI v0.9.0');
  assert.equal(
    fetch.mock.calls[1].arguments[0],
    'https://api.github.com/repos/openai/codex/releases/latest',
  );
});

test('HTML sources extract the right dates and article URLs', async (t) => {
  reply(
    t,
    `
    <h2 id="date-2026-11-01">时间: 2026-11-01</h2><h3>旧版</h3><p>略</p>
    <h2 id="date-2026-12-14">时间: 2026-12-14</h2><h3>新版</h3><p>全面开放</p>`,
    `<article><time datetime="2026-12-07">Dec 7, 2026</time>
    <h1><a href='/changelog/shared'>Shared Agents</a></h1><p>Collaboration</p></article>`,
    `<li><a href="/news/test">An announcement</a><a href="/news/test">Details</a><time>Dec 12, 2026</time></li>`,
  );
  const { items } = await collect({
    sources: ['deepseek', 'cursor', 'anthropic'].map(src),
    concurrency: 1,
  });
  assert.deepEqual(
    items.map((i) => i.title),
    ['新版', '旧版', 'Shared Agents', 'An announcement'],
  );
  assert.equal(items[0].url, 'https://api-docs.deepseek.com/zh-cn/updates/#date-2026-12-14');
  assert.equal(items[2].url, 'https://cursor.com/changelog/shared');
  assert.equal(items[3].publishedAt, '2026-12-12T00:00:00.000Z');
  assert.equal(items[3].summary, 'Details');
});

test('failed sources cannot take down healthy ones or create invented timestamps', async (t) => {
  const bad = [
    new Response('rate limited', { status: 429 }),
    new Response('<html>Not an RSS feed</html>'),
    new Response('<rss>' + item('no date', '/foo').replace(/<pubDate>.*?<\/pubDate>/, '') + '</rss>'),
    new Response('<rss>' + item('OK', '/bar') + '</rss>'),
  ];
  t.mock.method(globalThis, 'fetch', async () => bad.shift());
  const { items, status } = await collect({ sources: ['qbitai', 'techcrunch', 'mit', 'openai'].map(src) });
  assert.deepEqual(
    status.map((s) => s.ok),
    [false, false, false, true],
  );
  assert.equal(status[0].error, 'HTTP 429');
  assert.deepEqual(
    items.map((i) => i.title),
    ['OK'],
  );
});

test('monorepo package tags stay out of the Vercel AI SDK feed', async (t) => {
  const vercel = (tag, body) =>
    entry(encodeURIComponent(tag), 'Vercel AI SDK ' + tag)
      .replace('openai/codex', 'vercel/ai')
      .replace('openai/codex', 'vercel/ai')
      .replace('Faster loading', body);
  reply(
    t,
    '<feed>' +
      vercel('@ai-sdk/workflow@2.0.138', 'Patch Changes 7a83415 : fix(workflow): forward custom data') +
      vercel('ai@6.0.1', 'Patch Changes Updated dependencies') +
      vercel('ai@6.1.0', 'Adds a workflow helper') +
      '</feed>',
  );
  const { items } = await collect({ sources: [src('vercel-ai')] });
  assert.deepEqual(
    items.map((i) => i.version),
    ['ai@6.1.0'],
  );
});

test('exclude internal builds and package aliases from stable release coverage', async (t) => {
  reply(
    t,
    '<feed>' + entry('viable%2Fstrict%2F1797346401') + entry('v2.6.0') + '</feed>',
    '<feed>' + entry('clai2-bleeding') + entry('v2.1.0') + '</feed>',
    '<feed>' + entry('stable') + entry('v1') + entry('n8n%403.6.4') + '</feed>',
  );
  const { items } = await collect({ sources: ['pytorch', 'pydantic-ai', 'n8n'].map(src), concurrency: 1 });
  assert.deepEqual(
    items.map((i) => i.version),
    ['v2.6.0', 'v2.1.0', 'n8n@3.6.4'],
  );
});

test('InfoQ only includes AI stories, The Verge Atom drops footer links', async (t) => {
  reply(
    t,
    '<rss>' + item('探讨智能体落地实践', '/news/123') + item('企业存储方案', '/news/124') + '</rss>',
    '<feed><entry><title>Introducing the new model</title><link href="/ai/123" rel="alternate"/><updated>2026-12-11T11:00:00Z</updated><summary>Details. Read the full story at The Verge.</summary></entry></feed>',
  );
  const { items } = await collect({ sources: ['infoq', 'theverge'].map(src), concurrency: 1 });
  assert.deepEqual(
    items.map((i) => i.title),
    ['探讨智能体落地实践', 'Introducing the new model'],
  );
  assert.equal(items[1].summary, 'Details.');
});

test('domestic sources read public JSON lists, keep AI stories and build reader links', async (t) => {
  reply(
    t,
    JSON.stringify({
      articles: [
        { title: '机器人登顶精细操作', slug: '2026-12-21-3', publishedAt: '2026/12/21 11:03', content: '摘要...' },
        { title: '缺少链接', slug: '../x', publishedAt: '2026/12/21 11:03' },
      ],
    }),
    '<rss>' +
      item('阿里云预测明年 AI 市场', 'https://36kr.com/p/1?f=rss') +
      item('A股三大指数集体收涨', 'https://36kr.com/newsflashes/2?f=rss').replace('示例', '人工智能板块') +
      '</rss>',
    JSON.stringify({
      posts: [
        { id: 375704, title: '「中杯模型」成为 AI 竞争焦点', abstract: '旗舰慢下来。', published_at: '2026-12-21T14:05:47.663+08:00' },
        { id: 375705, title: '星舰试飞取消', abstract: '燃料泄漏。', published_at: '2026-12-21T14:05:47.663+08:00' },
      ],
    }),
    '{"data":[' +
      '{"target":{"id":2116216257628353300,"type":"question","title":"如何看待 DeepSeek 频繁宕机？","excerpt":"<b>报道</b>","created":1797325273,"url":"https://api.zhihu.com/questions/2116216257628353155"}},' +
      '{"target":{"type":"question","title":"为什么古生物都长得比较吓人?","created":1797325273,"url":"https://api.zhihu.com/questions/570157975"}}]}',
  );
  const { items, status } = await collect({
    sources: ['jiqizhixin', '36kr', 'geekpark', 'zhihu'].map(src),
    concurrency: 1,
  });
  assert.ok(status.every((s) => s.ok));
  assert.deepEqual(
    items.map(({ url, publishedAt, summary }) => [url, publishedAt, summary]),
    [
      ['https://www.jiqizhixin.com/articles/2026-12-21-3', '2026-12-21T03:03:00.000Z', '摘要…'],
      ['https://36kr.com/p/1', '2026-12-15T12:00:00.000Z', '测试 & 示例'],
      ['https://www.geekpark.net/news/375704', '2026-12-21T06:05:47.663Z', '旗舰慢下来。'],
      ['https://www.zhihu.com/question/2116216257628353155', '2026-12-15T09:01:13.000Z', '报道'],
    ],
  );
});

test('a JSON source that answers with a challenge page is reported, not read as empty', async (t) => {
  reply(t, '<html>verify</html>', '{"data":[]}');
  const { items, status } = await collect({ sources: ['geekpark', 'zhihu'].map(src), concurrency: 1 });
  assert.deepEqual(items, []);
  assert.deepEqual(
    status.map((s) => [s.ok, s.error]),
    [
      [false, '未识别到 JSON 列表'],
      [false, '未识别到 知乎热榜 列表'],
    ],
  );
});

test('GitHub pressure stays bounded without changing source order', async (t) => {
  let active = 0;
  let peak = 0;
  const sources = ['codex', 'claude-code', 'qwen', 'kimi', 'openai'].map(src);
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === src('openai').feed) return new Response('<rss>' + item('AI', '/ai') + '</rss>');
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return new Response('<feed>' + entry('v1.0.0') + '</feed>');
  });
  const { items, status } = await collect({ sources });
  assert.equal(peak, 2);
  assert.deepEqual(
    items.map((i) => i.sourceId),
    sources.map((s) => s.id),
  );
  assert.ok(status.every((s) => s.ok));
});

test('only the limited origin stops for the current poll, including the API fallback', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url);
    if (url.startsWith('https://api.github.com/')) {
      return new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
    }
    if (url === src('openai').feed) return new Response('<rss>' + item('AI', '/ai') + '</rss>');
    return new Response('<feed>' + entry('v1.1.0-beta.1') + '</feed>');
  });
  const sources = ['codex', 'qwen', 'openai'].map(src);
  const { status } = await collect({ sources, concurrency: 1 });
  assert.deepEqual(
    status.map((s) => s.ok),
    [false, false, true],
  );
  const calls = () => requests.filter((url) => url.startsWith('https://api.github.com/')).length;
  assert.equal(calls(), 1);
  await collect({ sources: [src('codex')] });
  assert.equal(calls(), 2);
});

test('rate-limited Atom feed does not trigger a fallback storm', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 429 }));
  const { status } = await collect({ sources: ['codex', 'qwen'].map(src), concurrency: 1 });
  assert.ok(status.every((s) => !s.ok));
  assert.equal(fetch.mock.calls.length, 1);
});
