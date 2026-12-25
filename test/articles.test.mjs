import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { shape, withArticles, writeArticles } from '../lib/articles.mjs';
import { articlePage, writeArticleFiles } from '../lib/article-files.mjs';
import { build } from '../lib/store.mjs';

// An English page of a realistic length, with the two figures the article may quote.
const page =
  'The build tool now ships version 2.4 with a rewritten cache. In our benchmark a cold build fell from 95 seconds ' +
  'to 31 seconds on the same machine. ' +
  'The cache stores the result of every step by the hash of its inputs, and teams can share it across machines. '.repeat(4);
const sentence = '新的缓存按每一步输入的哈希保存结果，团队成员之间可以共用同一份缓存，重复的步骤不会再跑一遍。';
const draft = (more = {}) => ({
  title: '构建工具重写缓存，冷启动明显变快',
  lede: '这次更新重写了缓存，同一台机器上的冷构建从 95 秒降到 31 秒。',
  sections: [
    { heading: '改了什么', paragraphs: [sentence.repeat(3), '版本号是 2.4。升级之后旧的缓存目录需要清空一次。'] },
    { heading: '对团队意味着什么', paragraphs: [sentence.repeat(3)] },
  ],
  points: ['冷构建从 95 秒降到 31 秒', '缓存可以在机器之间共用'],
  ...more,
});
const reply = (more) => JSON.stringify(draft(more));
const story = (n, more = {}) => ({
  id: String(n).padStart(18, '0'),
  url: 'https://example.org/posts/' + n,
  sourceId: 'release',
  sourceName: '开发日志',
  category: '编程工具',
  title: '构建工具 ' + n,
  summary: '摘要',
  ...more,
});
const edition = (date, ...stories) => ({ date, stories });

test('a reply becomes an article only when it is plain Chinese prose with enough to read', () => {
  const article = shape('```json\n' + reply() + '\n```', page);
  assert.deepEqual(Object.keys(article), ['title', 'lede', 'sections', 'points']);
  assert.equal(article.sections.length, 2);
  assert.equal(article.points.length, 2);
  for (const raw of [
    'not json',
    '{"skip":true}',
    reply({ title: 'Build tool rewrites its cache' }),
    reply({ title: '<b>构建工具</b>' }),
    reply({ lede: '详情见 https://example.org/x 。' }),
    reply({ sections: draft().sections.slice(0, 1) }),
    reply({ sections: draft().sections.map((s) => ({ ...s, paragraphs: ['太短。'] })) }),
  ])
    assert.equal(shape(raw, page), null, raw.slice(0, 40));
});

test('figures the page does not contain and passages lifted from it never reach the reader', () => {
  // The invented speed-up goes, and the sentences around it stay.
  const invented = shape(
    reply({
      sections: [
        { heading: '改了什么', paragraphs: [sentence.repeat(3) + '官方称速度提升了 300%。' + '旧的缓存目录需要清空一次。'] },
        draft().sections[1],
      ],
      points: ['速度提升 300%', '缓存可以在机器之间共用'],
    }),
    page,
  );
  assert.ok(!JSON.stringify(invented).includes('300'));
  assert.ok(invented.sections[0].paragraphs[0].endsWith('旧的缓存目录需要清空一次。'));
  assert.deepEqual(invented.points, ['缓存可以在机器之间共用']);
  // A headline number is not trimmed, so the whole article is refused.
  assert.equal(shape(reply({ title: '构建速度提升 300% 的新版本' }), page), null);
  // A paragraph copied from a Chinese page is dropped. Here that leaves too little to publish.
  const chinese = sentence.repeat(9);
  assert.equal(shape(reply({ lede: '这次更新重写了缓存。', points: [] }), chinese), null);
});

test('the desk writes the latest edition a few stories at a time and gives up on a page after two tries', async () => {
  const cache = {
    daily: [edition('2026-12-15', story(1), story(2), story(3)), edition('2026-12-14', story(4))],
    articles: { [story(9).id]: { ...draft(), at: 'x' }, [story(4).id]: { ...draft(), at: 'x' } },
  };
  const read = [], asked = [];
  const readPage = async (url) => {
    read.push(url.slice(-1));
    if (url.endsWith('2')) throw new Error('blocked');
    return { text: url.endsWith('3') ? '请登录后查看' : page };
  };
  const write = async (packet) => {
    asked.push(packet);
    return reply();
  };
  const run = () => writeArticles({ cache, now: Date.parse('2026-12-15T00:17:00Z'), write, readPage, perRun: 2 });
  assert.equal(await run(), 1);
  assert.deepEqual(read, ['1', '2']);
  // The model sees the page and the title, and nothing that could steer where a link goes.
  assert.deepEqual(Object.keys(asked[0]), ['task', 'title', 'source', 'text']);
  assert.equal(cache.articles[story(1).id].at, '2026-12-15T00:17:00.000Z');
  // Articles of editions no longer kept are removed, and older editions keep theirs.
  assert.deepEqual(Object.keys(cache.articles).sort(), [story(1).id, story(2).id, story(4).id]);
  assert.equal(await run(), 0);
  assert.equal(await run(), 0);
  assert.equal(await run(), 0);
  // The blocked page and the login wall were each tried twice, and the model was asked once.
  assert.deepEqual(read, ['1', '2', '2', '3', '3']);
  assert.equal(asked.length, 1);
  // Without a model or a reader nothing is attempted and nothing is lost.
  assert.equal(await writeArticles({ cache, now: 0 }), 0);
  assert.ok(cache.articles[story(1).id].title);

  const [latest, older] = withArticles(cache.daily, cache.articles);
  assert.deepEqual(latest.stories.map((s) => !!s.article), [true, false, false]);
  assert.deepEqual(Object.keys(latest.stories[0].article), ['lede', 'points']);
  assert.ok(older.stories[0].article);
});

test('an article is a page of its own, with a title and description a forwarded link can show', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'radar-read-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pick = story(1, { url: 'https://example.org/posts/1?a=1&b=2', sourceName: 'A&B <日志>' });
  const html = articlePage(pick, shape(reply(), page), '2026-12-15');
  assert.match(html, /<title>构建工具重写缓存，冷启动明显变快 · AI 智探<\/title>/);
  assert.match(html, /<meta property="og:description" content="这次更新重写了缓存/);
  assert.match(html, /<article class="read" data-id="000000000000000001" data-date="2026-12-15" data-meta="A&amp;B &lt;日志&gt; · 编程工具">/);
  assert.ok(html.includes('href="https://example.org/posts/1?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">阅读 A&amp;B &lt;日志&gt; 原文</a>'));
  assert.ok(html.includes('href="../#daily/2026-12-15"'));
  assert.ok(html.includes('data-share="article"'));
  // The local server and Pages both refuse inline scripts, so the page has none.
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)|\son[a-z]+=|javascript:/i);
  assert.throws(() => articlePage({ ...pick, url: 'javascript:alert(1)' }, shape(reply(), page), '2026-12-15'));

  const articles = { [story(1).id]: shape(reply(), page), [story(2).id]: { x: 2 } };
  assert.equal(await writeArticleFiles(dir, [edition('2026-12-15', story(1), story(2))], articles), 1);
  assert.deepEqual(await readdir(join(dir, 'read')), [story(1).id + '.html']);
  // An edition without articles leaves no empty folder behind.
  const empty = join(dir, 'empty');
  assert.equal(await writeArticleFiles(empty, [edition('2026-12-15', story(2))], articles), 0);
  await assert.rejects(readdir(empty));
});

test('a build publishes the articles it wrote and keeps them when a later run cannot write', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'radar-articles-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const item = {
    sourceId: 'deepseek',
    url: 'https://example.test/posts/123',
    publishedAt: '2026-12-14',
    title: '开发者功能更新',
    summary: '测试内容',
  };
  const settings = {
    out: dir,
    dir,
    env: {},
    now: Date.parse('2026-12-15T00:17:00Z'),
    collector: async () => ({ items: [item], status: [{ id: 'deepseek', count: 1, ok: true }] }),
  };
  let calls = 0;
  const compose = async () => (calls++, reply());
  // Tests never read the network: without a page reader nothing is written.
  const plain = await build({ ...settings, compose });
  assert.equal(plain.daily[0].stories[0].article, undefined);
  assert.equal(calls, 0);

  const first = await build({ ...settings, compose, pageReader: async () => ({ text: page }) });
  const pick = first.daily[0].stories[0];
  assert.deepEqual(pick.article.points, draft().points);
  assert.equal(calls, 1);
  assert.match(await readFile(join(dir, 'read', pick.id + '.html'), 'utf8'), /<h1>构建工具重写缓存，冷启动明显变快<\/h1>/);
  assert.match(await readFile(join(dir, 'snapshot.js'), 'utf8'), /"article":\{"lede"/);

  // The article is kept in the cache, so an offline build publishes it without a model.
  const later = await build({ ...settings, offline: true, collector: () => assert.fail('unexpected call') });
  assert.ok(later.daily[0].stories[0].article);
  const again = await build({ ...settings, compose, pageReader: () => assert.fail('already written') });
  assert.ok(again.daily[0].stories[0].article);
  assert.equal(calls, 1);
});
