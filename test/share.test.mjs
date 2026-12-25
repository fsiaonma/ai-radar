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
// A browser as the share script sees it: an address and a small store.
const browser = (search, kept = {}) => ({
  location: { search, protocol: 'https:', hostname: 'radar.example.org', origin: 'https://radar.example.org', pathname: '/' },
  localStorage: {
    getItem: (key) => kept[key] ?? null,
    setItem: (key, value) => void (kept[key] = String(value)),
    removeItem: (key) => void delete kept[key],
  },
});
const site = 'https://radar.example.org/';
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

test('the Official Account layout is inline-styled text that the editor keeps', () => {
  const html = share.wechat(issue);
  // The editor drops style sheets, classes and scripts. Without articles there is nothing to link.
  assert.doesNotMatch(html, /<(?:a|script|style|img|link)\b|\sclass=|\sid=|var\(/);
  assert.doesNotMatch(html, /<(?!\/?(?:section|p|span|strong|br)\b)/);
  assert.match(html, /2026 年 12 月 15 日 星期二 · 从 6 个来源的 12 条资讯中精选 3 条/);
  assert.match(html, /开发日志 · 发布 · 3 家报道/);
  assert.match(html, /为什么值得看<\/strong>　回归测试可以放进同一环境。/);
  assert.match(html, /开发者影响<\/strong>　需要升级运行时。/);
  assert.match(html, /tool 2\.1\.0/);
  // Untrusted headlines stay text, and a link prompt is not an excerpt.
  assert.ok(html.includes('&#60;img src=x onerror=alert(1)&#62;'));
  assert.ok(!html.includes('点击查看原文'));
  // One heading per section, and every original listed by its number.
  assert.equal(html.split('>工程实践<').length - 1, 1);
  assert.ok(html.includes('[03] 构建工具 3<br><span style="word-break:break-all;">https://example.org/posts/3?a=1&#38;b=2</span>'));
  assert.ok(!html.includes(site));
});

test('a pick with an article is laid out with its opening and takeaways, and nothing links back', () => {
  const read = {
    ...issue,
    stories: [
      { ...issue.stories[0], page: true, publishedAt: '2026-12-14T06:38:00.000Z', article: { lede: '新版本把回归测试放进了构建。', points: ['升级前先跑一遍 <测试>', '旧插件需要重写'] } },
      ...issue.stories.slice(1),
    ],
  };
  const html = share.wechat(read);
  assert.doesNotMatch(html, /<a\b|radar\.example\.org|github\.io|read\//);
  // Times are Beijing times.
  assert.ok(html.includes('开发日志 · 发布 · 12 月 14 日 14:38 · 3 家报道'));
  assert.ok(html.includes('新版本把回归测试放进了构建。'));
  assert.ok(!html.includes('第 1 条的摘要。'));
  assert.ok(html.includes('升级前先跑一遍 &#60;测试&#62;'));
  // Every original is still credited.
  assert.ok(html.includes('[01] 构建工具 1<br>'));
  const text = share.plain(read);
  assert.match(text, /新版本把回归测试放进了构建。\n· 升级前先跑一遍 <测试>\n· 旧插件需要重写\n/);
  assert.ok(!text.includes('read/'));
});

test('a push has a post for each headline and industry story, and one for the tool updates', () => {
  const stories = ['头条', '头条', '头条', '行业与职业', '行业与职业', '行业与职业', '工具与模型更新', '工具与模型更新', '工具与模型更新', '工具与模型更新']
    .map((section, i) => story(i + 1, { section }));
  const posts = share.plan({ ...issue, stories });
  assert.equal(posts.length, 7);
  assert.equal(posts[0].title, stories[0].title);
  assert.equal(posts[6].title, '12 月 15 日工具与模型更新：4 条值得看');
  assert.deepEqual(posts[6].stories, stories.slice(6));
  const roundup = share.wechat({ ...issue, stories: posts[6].stories }, '工具与模型更新');
  assert.ok(roundup.includes('AI 智探 · 工具与模型更新'));
  assert.ok(roundup.includes('4 条'));
  assert.doesNotMatch(roundup, /<a\b|从 \d+ 个来源/);
});

test('one article becomes a post of its own, with its source and no link to the site', () => {
  const html = share.wechatArticle({
    meta: '开发日志 · 发布',
    time: '12 月 14 日 14:38',
    lede: '开头 <b>。',
    sections: [{ heading: '改了什么', paragraphs: ['第一段。', '第二段。'] }],
    points: ['先试一遍'],
    source: '开发日志',
    url: 'https://example.org/posts/1?a=1&b=2',
  });
  assert.doesNotMatch(html, /<(?!\/?(?:section|p|span|strong|br)\b)/);
  for (const part of ['开发日志 · 发布 · 12 月 14 日 14:38', '开头 &#60;b&#62;。', '改了什么', '第二段。', '先试一遍', 'https://example.org/posts/1?a=1&#38;b=2'])
    assert.ok(html.includes(part), part);
});

test('the plain text fallback carries the same edition', () => {
  const text = share.plain(issue);
  assert.match(text, /^AI 智探 · 今日精选 · 2026 年 12 月 15 日 星期二\n\n从 6 个来源/);
  assert.match(text, /01 构建工具 1\n开发日志 · 发布 · 3 家报道\n第 1 条的摘要。\n为什么值得看：回归测试可以放进同一环境。\nhttps:\/\/example\.org\/posts\/1\?a=1&b=2/);
  assert.ok(text.endsWith('AI 智探 · 给程序员的 AI 资讯与职业洞察'));
});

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

test('readers get the poster, and the Official Account layout is switched on by the owner', () => {
  const data = { daily: [issue] };
  const page = (more = {}) => runInNewContext(`${shareCode}\n${reportsCode}\nreports.daily()`, { ...globals, data, ...more });
  const withShare = page(browser(''));
  assert.match(withShare, /data-share="poster" data-date="2026-12-15"/);
  assert.doesNotMatch(withShare, /data-share="wechat"/);
  // The switch is remembered by the browser until it is turned off again.
  const kept = {};
  assert.match(page(browser('?owner=1', kept)), /data-share="wechat" data-date="2026-12-15"/);
  assert.match(page(browser('', kept)), /data-share="wechat"/);
  assert.doesNotMatch(page(browser('?owner=0', kept)), /data-share="wechat"/);
  assert.doesNotMatch(page(browser('', kept)), /data-share="wechat"/);
  // A browser that refuses storage simply shows what a reader sees.
  assert.doesNotMatch(page(), /data-share="wechat"/);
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
