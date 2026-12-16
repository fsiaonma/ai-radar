import test from 'node:test';
import assert from 'node:assert/strict';
import { updateTrending } from '../lib/trending.mjs';

const start = Date.parse('2026-12-15T16:18:15Z');
const card = (name, stars, today, extra = '') => `
  <article class="Box-row">
    <a href="/login">Star</a>
    <h2 class="h3">
      <a data-view-component="true" href="/${name}"><svg></svg> ${name}</a>
    </h2>
    ${extra}
    <a href="/${name}/stargazers"><svg><path></path></svg> ${stars}</a>
    <a href="/${name}/forks">997</a>
    <span class="float-sm-right"><svg></svg> ${today} star${today === '1' ? '' : 's'} today
    </span>
  </article>`;
const first = card(
  'example-org/demo.js',
  '15,019',
  '1,054',
  `
  <p><b>AI</b> &amp; &#x1f4a1; <script>explode()</script>&#20248;化&#x202E;</p>
  <span itemprop="programmingLanguage">C++</span>`,
);
const second = card('dev/paint', '421', '1');
const poll = (html, previous, now = start) =>
  updateTrending({ previous, now, fetchImpl: async () => new Response(html) });

test('daily chart preserves rank, cleans markup and distinguishes daily stars from observation changes', async () => {
  let request;
  const initial = await updateTrending({
    now: start,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response('<!--ignore-->' + first + second);
    },
  });
  assert.equal(request.url, 'https://github.com/trending?since=daily');
  assert.equal(request.options.redirect, 'error');
  assert.ok(request.options.signal instanceof AbortSignal);
  assert.equal(initial.error, null);
  assert.equal(initial.lastSuccess, new Date(start).toISOString());
  assert.equal(initial.previousAt, null);
  assert.equal(initial.items.length, 2);
  assert.deepEqual(initial.items[0], {
    name: 'example-org/demo.js',
    url: 'https://github.com/example-org/demo.js',
    description: 'AI & 💡 优化',
    language: 'C++',
    ai: true,
    stars: 15019,
    todayStars: 1054,
    rank: 1,
    delta: null,
    previousRank: null,
  });
  assert.equal(initial.items[1].language, '');
  assert.equal(initial.items[1].description, '');
  assert.equal(initial.items[1].ai, false);
  assert.equal(initial.items[1].todayStars, 1);
});

test('latest successful observation survives throttling, case changes, new entries and rank changes', async () => {
  const previous = await poll(first + second);
  const failed = await updateTrending({
    previous,
    now: start + 3600000,
    fetchImpl: async () => new Response('Temporarily unavailable', { status: 429 }),
  });
  assert.match(failed.error, /429/);
  assert.equal(failed.lastSuccess, previous.lastSuccess);
  assert.equal(failed.previousAt, null);
  assert.deepEqual(failed.items, previous.items);
  const current = await poll(
    card('Dev/Paint', '435', '102') +
      card('new/editor', '57', '22') +
      card('example-org/demo.js', '15018', '500'),
    failed,
    start + 7500000,
  );
  assert.equal(current.previousAt, previous.lastSuccess);
  assert.equal(current.lastSuccess, new Date(start + 7500000).toISOString());
  assert.deepEqual(
    current.items.map(({ rank, previousRank, delta }) => [rank, previousRank, delta]),
    [
      [1, 2, 14],
      [2, null, null],
      [3, 1, -1],
    ],
  );
  const invalid = await poll('No results', current, start + 10800000);
  assert.equal(invalid.previousAt, current.previousAt);
  assert.deepEqual(invalid.items, current.items);
});

test('invalid, duplicate, unsafe or partial charts do not replace the last complete list', async () => {
  const previous = await poll(first + second);
  for (const html of [
    '<html>rate limited</html>',
    first + first,
    card('dev/..', '421', '1'),
    second.replace('href="/dev/paint"', 'href="https://other.invalid/dev/paint"'),
    second.replace('href="/dev/paint"', 'href="javascript:alert(1)"'),
    first + second.replace('421', '4,21'),
    first + second.replace('1 star today', '1 star this month'),
    first + second.replace('</article>', ''),
    first + ' '.repeat(2_000_000),
  ]) {
    const next = await poll(html, previous, start + 3600000);
    assert.ok(next.error);
    assert.equal(next.lastSuccess, previous.lastSuccess);
    assert.deepEqual(next.items, previous.items);
  }
});

test('initial fetch failure does not invent data or leak exception details', async () => {
  const empty = await updateTrending({
    now: start,
    fetchImpl: async () => {
      throw new DOMException('private detail', 'TimeoutError');
    },
  });
  assert.deepEqual(empty, {
    checkedAt: new Date(start).toISOString(),
    lastSuccess: null,
    previousAt: null,
    items: [],
    error: 'GitHub 请求超时',
  });
});
