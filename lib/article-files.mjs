// One static page per picked story. A page that needs no script to show its text opens fast
// inside WeChat, and its own address and title are what a forwarded link displays.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { finished, hasPage } from './articles.mjs';

const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const when = (value) => {
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return '';
  const t = new Date(at + 8 * 3600_000).toISOString();
  const day = `${Number(t.slice(5, 7))} 月 ${Number(t.slice(8, 10))} 日`;
  return /^\d{4}-\d\d-\d\d(?:T00:00:00(?:\.000)?Z)?$/.test(value) ? day : `${day} ${t.slice(11, 16)}`;
};

function originalURL(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw new Error('解读的原文链接无效');
  return url.href;
}

// What the page says when there is no article: the edition's own summary and reasons.
function briefOf(story) {
  const summary = story.summary && !/^点击查看原文[>＞]*$/.test(story.summary) ? story.summary : '';
  const sections = [
    [story.section ? '为什么值得看' : '为何关注', story.why],
    ['开发者影响', story.impact],
  ]
    .filter(([, text]) => text)
    .map(([heading, text]) => ({ heading, paragraphs: [text] }));
  return { title: story.title, lede: summary, sections, points: [] };
}

export function articlePage(story, written, date) {
  const article = written || briefOf(story);
  const description = article.lede || article.title;
  const kind = story.type || story.category;
  const meta = [story.sourceName, kind, when(story.publishedAt) || date].filter(Boolean).map(esc).join(' · ');
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="description" content="${esc(description)}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="AI 智探" />
    <meta property="og:title" content="${esc(article.title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta name="color-scheme" content="light dark" />
    <title>${esc(article.title)} · AI 智探</title>
    <link rel="icon" href="../mark.svg" />
    <link rel="stylesheet" href="../style.css?v=3" />
    <link rel="stylesheet" href="../share.css?v=2" />
    <link rel="stylesheet" href="../read.css?v=1" />
    <script src="../read.js?v=1"></script>
    <script defer src="../share.js?v=4"></script>
  </head>
  <body>
    <header>
      <div class="wrap top read-top">
        <a href="../#daily" aria-label="AI 智探 首页" class="brand"><img src="../mark.svg" alt="" />AI 智探</a>
        <a class="read-back" href="../#daily/${date}">今日精选 ${date.slice(5).replace('-', '/')}</a>
      </div>
    </header>
    <main class="wrap">
      <article class="read" data-id="${story.id}" data-date="${date}" data-meta="${esc([story.sourceName, kind].filter(Boolean).join(' · '))}" data-time="${esc(when(story.publishedAt))}"${written ? '' : ' data-brief'}>
        <p class="read-meta">${meta}</p>
        <h1>${esc(article.title)}</h1>
        ${article.lede ? `<p class="read-lede">${esc(article.lede)}</p>` : ''}
        ${article.sections
          .map(
            (s) => `<section>
          <h2>${esc(s.heading)}</h2>
          ${s.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('\n          ')}
        </section>`,
          )
          .join('\n        ')}
        ${
          article.points.length
            ? `<section class="read-points">
          <h2>读完可以带走的</h2>
          <ul>
            ${article.points.map((p) => `<li>${esc(p)}</li>`).join('\n            ')}
          </ul>
        </section>`
            : ''
        }
        <p class="read-origin">${written ? '这篇解读由 AI 编辑读过原文后整理，不是原文的翻译。细节和数字请以原文为准。' : '本站暂时没有这条的完整解读，上面是摘要。全文请看原文。'}
          <a class="read-source" href="${esc(originalURL(story.url))}" target="_blank" rel="noopener noreferrer">阅读 ${esc(story.sourceName)} 原文</a></p>
        <p class="read-tip" hidden>在微信里，点右上角「···」可以把这篇转发给朋友或分享到朋友圈。</p>
        <div class="read-actions">
          <button class="read-share" data-share="article">生成分享海报</button>
          <a href="../#daily/${date}">回到当期精选</a>
        </div>
      </article>
    </main>
    <footer class="wrap">
      <span>AI Radar</span>
      <a href="../#daily">今日精选</a>
      <a href="../#career">就业趋势</a>
    </footer>
  </body>
</html>
`;
}

export async function writeArticleFiles(out, daily = [], articles = {}) {
  const pages = daily.flatMap((issue) =>
    issue.stories
      .filter(hasPage)
      .map((story) => [story.id, articlePage(story, finished(articles, story.id), issue.date)]),
  );
  if (!pages.length) return 0;
  const dir = join(out, 'read');
  await mkdir(dir, { recursive: true });
  for (const [id, html] of pages) await writeFile(join(dir, id + '.html'), html);
  return pages.length;
}
