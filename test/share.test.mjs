import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const read = (name) => readFile(new URL('../public/' + name, import.meta.url), 'utf8');
const [shareCode, reportsCode] = await Promise.all([read('share.js'), read('reports.js')]);
const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const globals = { TextEncoder, URL, URLSearchParams, esc, icon: () => '', stamp: () => '', find: () => '', source: () => '' };
const share = runInNewContext(shareCode + '\nshare', { ...globals });
const story = (n, more = {}) => ({
  id: String(n).padStart(18, '0'),
  url: `https://example.org/posts/${n}?a=1&b=2`,
  sourceName: '开发日志',
  sourceId: 'release',
  category: '编程工具',
  title: '构建工具 ' + n,
  summary: `第 ${n} 条的摘要。`,
  ...more,
});
const issue = {
  date: '2026-12-15',
  generatedAt: '2026-12-16T00:17:00Z',
  headline: '构建工具 1',
  overview: '两款工具发布更新。',
  total: 12,
  sourceCount: 6,
  stories: [
    story(1, { section: '头条', type: '发布', outlets: 3, why: '回归测试可以放进同一环境。' }),
    story(2, { section: '工程实践', title: '<img src=x onerror=alert(1)>', summary: '点击查看原文>>' }),
    story(3, { section: '工程实践', impact: '需要升级运行时。' }),
  ],
  releases: [{ title: 'tool 2.1.0', url: 'https://example.org/releases/2.1.0' }],
};

test('the poster QR code is a valid symbol for an edition link', () => {
  const grid = share.qr('https://fsiaonma.github.io/elpis-radar/#daily/2026-12-21');
  assert.equal(grid.length, 33);
  assert.ok(grid.every((row) => row.length === 33));
  const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  for (const [x, y] of [[0, 0], [26, 0], [0, 26]])
    assert.deepEqual(
      finder.map((_, r) => grid[y + r].slice(x, x + 7).map(Number).join('')),
      finder,
    );
  // This symbol was read back with a reference decoder (jsQR) when the encoder was written.
  const digest = createHash('sha256')
    .update(grid.map((row) => row.map(Number).join('')).join('\n'))
    .digest('hex');
  assert.equal(digest, '14e774b4a32d49663ddef5b081dfc1d31bdc88537734258dfa578eff8e6bb864');
  assert.equal(share.qr('a'.repeat(106)).length, 41);
  assert.equal(share.qr('a'.repeat(107)), null);
});

test('poster text wraps by measured width, keeps Latin words whole and truncates', () => {
  const ctx = {
    measureText: (s) => ({ width: [...s].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0) }),
  };
  // Arrays from the reader's context are copied before comparing.
  const wrap = (...args) => [...share.wrap(ctx, ...args)];
  assert.deepEqual(wrap('GPT-Ada is now in private preview for GitHub Copilot', 20, 2), [
    'GPT-Ada is now in',
    'private preview fo…',
  ]);
  // A closing mark stays on the line it ends.
  assert.deepEqual(wrap('让团队写代码，再验证。好', 12, 5), ['让团队写代码，', '再验证。好']);
  assert.deepEqual(wrap('https://example.org/a-very-long-address', 20, 5), [
    'https://example.org/',
    'a-very-long-address',
  ]);
  assert.deepEqual(wrap('', 20, 2), []);
});

test('sharing adds only the poster button to an edition', () => {
  const data = { daily: [issue] };
  const withShare = runInNewContext(`${shareCode}\n${reportsCode}\nreports.daily()`, { ...globals, data });
  assert.match(withShare, /data-share="poster" data-date="2026-12-15"/);
  assert.equal(withShare.match(/data-share=/g)?.length, 1);
  const without = runInNewContext(`${reportsCode}\nreports.daily()`, { ...globals, data });
  assert.doesNotMatch(without, /data-share/);
  // Apart from the button the page is the same.
  const compact = (html) => html.replace(/\s+/g, '');
  assert.equal(compact(without), compact(withShare.replace(/<button class="share-action[\s\S]*?<\/button>/g, '')));
});

test('a pick opens on the site and keeps a link to the original', () => {
  const stories = [
    { ...issue.stories[0], page: true, article: { lede: '开头。', points: [] } },
    { ...issue.stories[1], page: true },
    issue.stories[2],
  ];
  const html = runInNewContext(`${reportsCode}\nreports.daily()`, { ...globals, data: { daily: [{ ...issue, stories }] } });
  const id = stories[0].id;
  assert.ok(html.includes(`<h2><a href="read/${id}.html">构建工具 1</a></h2>`));
  assert.ok(html.includes(`<a href="read/${id}.html">阅读解读</a><a href="https://example.org/posts/1?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">原文 </a>`));
  // A pick without an article opens its summary on the site. Without a page it opens the original.
  assert.ok(html.includes(`<a href="read/${stories[1].id}.html">查看摘要</a>`));
  assert.equal(html.split('class="story-links"').length - 1, 2);
  assert.ok(html.includes('<h2><a href="https://example.org/posts/3?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">构建工具 3 </a></h2>'));
});
